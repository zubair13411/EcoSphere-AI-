import mqtt, { type MqttClient } from 'mqtt';
import type { BackendDatabase } from './db';
import { verifyDeviceCredential } from './authMiddleware';
import { checkDeviceCommunicationWatchdog, ingestTelemetry } from './telemetryEngine';
import type { EnvironmentalAlertRecord, StoredMeasurementRecord, TelemetryIngestPayload } from './types';

export interface MqttWorkerStatus {
  configured: boolean;
  status: 'MQTT_PROVIDER_NOT_CONFIGURED' | 'CONNECTING' | 'CONNECTED' | 'DISCONNECTED' | 'ERROR';
  brokerUrl: string | null;
  topicPattern: string | null;
  messagesProcessed: number;
  deadLetters: number;
  lastError: string | null;
  lastMessageAt: string | null;
}

export class TelemetryIngestionWorker {
  private client: MqttClient | null = null;
  private watchdogTimer: NodeJS.Timeout | null = null;
  private status: MqttWorkerStatus;

  constructor(
    private readonly db: BackendDatabase,
    private readonly onTelemetryAccepted?: (
      measurement: StoredMeasurementRecord,
      alerts: EnvironmentalAlertRecord[],
    ) => void,
  ) {
    const brokerUrl = process.env.MQTT_BROKER_URL?.trim() || '';
    const topicPattern =
      process.env.MQTT_TOPIC_PREFIX?.trim() || 'ecosphere/devices/+/telemetry';

    if (!brokerUrl || brokerUrl.startsWith('MY_')) {
      this.status = {
        configured: false,
        status: 'MQTT_PROVIDER_NOT_CONFIGURED',
        brokerUrl: null,
        topicPattern: null,
        messagesProcessed: 0,
        deadLetters: 0,
        lastError: null,
        lastMessageAt: null,
      };
    } else {
      this.status = {
        configured: true,
        status: 'CONNECTING',
        brokerUrl: this.redactUrl(brokerUrl),
        topicPattern,
        messagesProcessed: 0,
        deadLetters: 0,
        lastError: null,
        lastMessageAt: null,
      };
    }
  }

  private redactUrl(raw: string): string {
    try {
      const parsed = new URL(raw);
      return `${parsed.protocol}//${parsed.hostname}${parsed.port ? `:${parsed.port}` : ''}`;
    } catch {
      return 'configured-broker';
    }
  }

  start(): void {
    const rawBrokerUrl = process.env.MQTT_BROKER_URL?.trim() || '';
    if (rawBrokerUrl && !rawBrokerUrl.startsWith('MY_')) {
      const topicPattern = this.status.topicPattern || 'ecosphere/devices/+/telemetry';
      this.client = mqtt.connect(rawBrokerUrl, {
        username: process.env.MQTT_USERNAME?.trim() || undefined,
        password: process.env.MQTT_PASSWORD?.trim() || undefined,
        reconnectPeriod: 5000,
      });

      this.client.on('connect', () => {
        this.status.status = 'CONNECTED';
        this.status.lastError = null;
        this.client?.subscribe(topicPattern, (err) => {
          if (err) {
            this.status.status = 'ERROR';
            this.status.lastError = err.message;
          }
        });
      });

      this.client.on('error', (err) => {
        this.status.status = 'ERROR';
        this.status.lastError = err.message;
      });

      this.client.on('close', () => {
        if (this.status.configured && this.status.status === 'CONNECTED') {
          this.status.status = 'DISCONNECTED';
        }
      });

      this.client.on('message', (topic, messageBuffer) => {
        void this.handleMqttMessage(topic, messageBuffer.toString('utf8'));
      });
    }

    this.watchdogTimer = setInterval(() => {
      checkDeviceCommunicationWatchdog(this.db);
    }, 60_000);
    this.watchdogTimer.unref();
  }

  private async handleMqttMessage(topic: string, rawPayload: string): Promise<void> {
    this.status.lastMessageAt = new Date().toISOString();
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawPayload) as Record<string, unknown>;
    } catch {
      this.status.deadLetters += 1;
      this.db.recordDeadLetter({
        id: `dlq-mqtt-${Date.now()}`,
        deviceId: null,
        measurementId: null,
        reason: `MQTT_MALFORMED_JSON on topic ${topic}`,
        rawPayloadJson: rawPayload.slice(0, 2048),
        retryCount: 0,
        createdAt: new Date().toISOString(),
      });
      return;
    }

    const topicParts = topic.split('/');
    const topicDeviceId = topicParts.length >= 3 ? topicParts[2] : undefined;
    const deviceId =
      typeof parsed.deviceId === 'string' && parsed.deviceId.trim()
        ? parsed.deviceId.trim()
        : topicDeviceId || '';
    const deviceToken = typeof parsed.deviceToken === 'string' ? parsed.deviceToken.trim() : '';

    const devAuth = this.db.getDeviceWithCredentialHash(deviceId);
    if (!devAuth || !deviceToken || !verifyDeviceCredential(deviceToken, devAuth.credentialHash)) {
      this.status.deadLetters += 1;
      this.db.recordDeadLetter({
        id: `dlq-mqtt-auth-${Date.now()}`,
        deviceId: deviceId || null,
        measurementId: typeof parsed.measurementId === 'string' ? parsed.measurementId : null,
        reason: 'MQTT_DEVICE_AUTH_FAILED',
        rawPayloadJson: rawPayload.slice(0, 2048),
        retryCount: 0,
        createdAt: new Date().toISOString(),
      });
      return;
    }

    const res = ingestTelemetry(this.db, {
      ...(parsed as unknown as TelemetryIngestPayload),
      deviceId,
    });
    if (res.ok && res.measurement) {
      this.status.messagesProcessed += 1;
      if (!res.deduplicated) {
        this.onTelemetryAccepted?.(res.measurement, res.createdAlerts ?? []);
      }
    } else {
      this.status.deadLetters += 1;
    }
  }

  getStatus(): MqttWorkerStatus {
    return { ...this.status };
  }

  async stop(): Promise<void> {
    if (this.watchdogTimer) {
      clearInterval(this.watchdogTimer);
      this.watchdogTimer = null;
    }
    if (this.client) {
      await new Promise<void>((resolve) => {
        this.client!.end(false, {}, () => resolve());
      });
      this.client = null;
    }
  }
}
