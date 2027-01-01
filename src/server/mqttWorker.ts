import crypto from 'node:crypto';
import mqtt, { type IClientOptions, type MqttClient } from 'mqtt';
import type { BackendDatabase } from './db';
import { verifyDeviceCredential } from './authMiddleware';
import { redactSecretsFromJson, stripSecretKeys } from './iot/iotEngine';
import { checkDeviceCommunicationWatchdog, ingestTelemetry } from './telemetryEngine';
import type { EnvironmentalAlertRecord, StoredMeasurementRecord, TelemetryIngestPayload } from './types';

export const DEFAULT_MQTT_TOPIC_PATTERN = 'ecosphere/devices/+/telemetry';

export interface MqttWorkerStatus {
  configured: boolean;
  running: boolean;
  status: 'MQTT_PROVIDER_NOT_CONFIGURED' | 'CONNECTING' | 'CONNECTED' | 'DISCONNECTED' | 'ERROR';
  brokerUrl: string | null;
  topicPattern: string | null;
  messagesProcessed: number;
  deadLetters: number;
  lastError: string | null;
  lastMessageAt: string | null;
}

type MqttAckCallback = (error: Error | number, reasonCode?: number) => void;

export async function handleMqttMessageBeforeAck(
  topic: string,
  payload: Buffer,
  processMessage: (topic: string, rawPayload: string) => Promise<void>,
  acknowledge: MqttAckCallback,
  onFailure?: (error: Error) => void,
): Promise<void> {
  try {
    await processMessage(topic, payload.toString('utf8'));
    acknowledge(0, 0);
  } catch (error) {
    const failure = error instanceof Error ? error : new Error('MQTT_MESSAGE_PERSISTENCE_FAILED');
    acknowledge(failure);
    onFailure?.(failure);
  }
}

export interface MqttWorkerOptions {
  brokerUrl?: string;
  topicPattern?: string;
  username?: string;
  password?: string;
  connectFn?: (brokerUrl: string, opts?: IClientOptions) => MqttClient;
  watchdogIntervalMs?: number;
}

const VALID_DEVICE_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/;

export function parseTelemetryTopic(
  topic: string,
  topicPattern = DEFAULT_MQTT_TOPIC_PATTERN,
): { ok: true; deviceId: string } | { ok: false; reason: string } {
  if (typeof topic !== 'string' || !topic.trim()) {
    return { ok: false, reason: 'MQTT_EMPTY_TOPIC' };
  }
  const cleanTopic = topic.trim();
  if (cleanTopic.includes('+') || cleanTopic.includes('#') || cleanTopic.includes('..') || cleanTopic.includes('\0')) {
    return { ok: false, reason: 'MQTT_INVALID_TOPIC_CHARS' };
  }

  const patternParts = topicPattern.trim().split('/').filter((seg) => seg.length > 0);
  const topicParts = cleanTopic.split('/').filter((seg) => seg.length > 0);

  // Enforce exact 4-segment default pattern ecosphere/devices/{deviceId}/telemetry
  // or matching wildcard segment count when a custom +/telemetry prefix is configured.
  const wildcardIndices = patternParts
    .map((seg, idx) => (seg === '+' ? idx : -1))
    .filter((idx) => idx >= 0);

  if (wildcardIndices.length !== 1 || patternParts.length !== topicParts.length) {
    return { ok: false, reason: 'MQTT_INVALID_TOPIC_STRUCTURE' };
  }

  const deviceIdx = wildcardIndices[0];
  for (let i = 0; i < patternParts.length; i++) {
    if (i === deviceIdx) continue;
    if (patternParts[i] !== topicParts[i]) {
      return { ok: false, reason: 'MQTT_INVALID_TOPIC_PREFIX' };
    }
  }

  const deviceId = topicParts[deviceIdx];
  if (!VALID_DEVICE_ID_PATTERN.test(deviceId)) {
    return { ok: false, reason: 'MQTT_INVALID_TOPIC_DEVICE_ID' };
  }

  return { ok: true, deviceId };
}

function makeDeadLetterId(prefix: string): string {
  return `${prefix}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
}

export class TelemetryIngestionWorker {
  private client: MqttClient | null = null;
  private watchdogTimer: NodeJS.Timeout | null = null;
  private started = false;
  private readonly rawBrokerUrl: string;
  private readonly configuredTopicPattern: string;
  private readonly username?: string;
  private readonly password?: string;
  private readonly connectFn: (brokerUrl: string, opts?: IClientOptions) => MqttClient;
  private readonly watchdogIntervalMs: number;
  private readonly onMessageDurable?: () => Promise<void> | void;
  private readonly persistedMeasurementIds = new Set<string>();
  private status: MqttWorkerStatus;

  constructor(
    private readonly db: BackendDatabase,
    private readonly onTelemetryAccepted?: (
      measurement: StoredMeasurementRecord,
      alerts: EnvironmentalAlertRecord[],
    ) => Promise<void> | void,
    options?: MqttWorkerOptions,
    onMessageDurable?: () => Promise<void> | void,
  ) {
    const rawUrl = (options?.brokerUrl ?? process.env.MQTT_BROKER_URL ?? '').trim();
    const topicPattern = (
      options?.topicPattern ??
      process.env.MQTT_TOPIC_PREFIX ??
      DEFAULT_MQTT_TOPIC_PATTERN
    ).trim() || DEFAULT_MQTT_TOPIC_PATTERN;

    this.rawBrokerUrl = rawUrl && !rawUrl.startsWith('MY_') ? rawUrl : '';
    this.configuredTopicPattern = topicPattern;
    this.username = (options?.username ?? process.env.MQTT_USERNAME ?? '').trim() || undefined;
    this.password = (options?.password ?? process.env.MQTT_PASSWORD ?? '').trim() || undefined;
    this.connectFn = options?.connectFn ?? ((url, opts) => mqtt.connect(url, opts));
    this.watchdogIntervalMs = options?.watchdogIntervalMs ?? 60_000;
    this.onMessageDurable = onMessageDurable;

    if (!this.rawBrokerUrl) {
      this.status = {
        configured: false,
        running: false,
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
        running: false,
        status: 'DISCONNECTED',
        brokerUrl: this.redactUrl(this.rawBrokerUrl),
        topicPattern: this.configuredTopicPattern,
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

  private recordSafeDeadLetter(params: {
    prefix: string;
    deviceId: string | null;
    measurementId: string | null;
    reason: string;
    rawPayload: string;
  }): void {
    this.status.deadLetters += 1;
    this.db.recordDeadLetter({
      id: makeDeadLetterId(params.prefix),
      deviceId: params.deviceId,
      measurementId: params.measurementId,
      reason: params.reason,
      rawPayloadJson: redactSecretsFromJson(params.rawPayload),
      retryCount: 0,
      createdAt: new Date().toISOString(),
    });
  }

  start(): void {
    if (this.started) {
      return;
    }
    this.started = true;
    this.status.running = true;

    if (this.rawBrokerUrl) {
      this.status.status = 'CONNECTING';
      this.status.lastError = null;
      const protocolVersion = Number(process.env.MQTT_PROTOCOL_VERSION || 5);
      if (protocolVersion !== 5) {
        this.status.status = 'ERROR';
        this.status.lastError = 'MQTT_DURABLE_ACK_REQUIRES_MQTT5';
        throw new Error('MQTT durable acknowledgement requires an MQTT 5 broker. Set MQTT_PROTOCOL_VERSION=5 and verify broker support.');
      }
      const client = this.connectFn(this.rawBrokerUrl, {
        username: this.username,
        password: this.password,
        protocolVersion: 5,
        clientId: process.env.MQTT_CLIENT_ID || 'ecosphere-ai-ingestor',
        clean: false,
        properties: { sessionExpiryInterval: 86_400 },
        reconnectPeriod: 5000,
        rejectUnauthorized: true,
        customHandleAcks: (topic, payload, _packet, callback) => {
          void handleMqttMessageBeforeAck(
            topic,
            payload,
            (messageTopic, rawPayload) => this.handleMqttMessage(messageTopic, rawPayload),
            callback,
            (error) => {
              this.status.status = 'ERROR';
              this.status.lastError = redactSecretsFromJson(error.message, 256);
              // No PUBACK/PUBREC is sent. Closing the connection lets the broker
              // redeliver the unacknowledged packet on the persistent MQTT 5 session.
              const stream = client.stream as unknown as { destroy?: (error?: Error) => void };
              stream.destroy?.(error);
            },
          );
        },
      });
      this.client = client;

      client.on('connect', () => {
        if (!this.started) return;
        this.status.status = 'CONNECTED';
        this.status.lastError = null;
        client.subscribe(this.configuredTopicPattern, { qos: 1 }, (err) => {
          if (err) {
            this.status.status = 'ERROR';
            this.status.lastError = err.message;
          }
        });
      });

      client.on('reconnect', () => {
        if (!this.started) return;
        this.status.status = 'CONNECTING';
      });

      client.on('error', (err) => {
        this.status.status = 'ERROR';
        this.status.lastError = err?.message ? redactSecretsFromJson(err.message, 256) : 'MQTT_CLIENT_ERROR';
      });

      client.on('close', () => {
        if (this.status.configured && (this.status.status === 'CONNECTED' || this.status.status === 'CONNECTING')) {
          this.status.status = 'DISCONNECTED';
        }
      });

      client.on('message', (_topic: string, _messageBuffer: Buffer, packet) => {
        // QoS 1/2 is processed by customHandleAcks before acknowledgement.
        // QoS 0 has no broker acknowledgement and is rejected as non-durable.
        if (packet.qos === 0) this.status.lastError = 'MQTT_QOS0_REJECTED_NON_DURABLE';
      });
    }

    if (this.watchdogIntervalMs > 0) {
      this.watchdogTimer = setInterval(() => {
        checkDeviceCommunicationWatchdog(this.db);
      }, this.watchdogIntervalMs);
      this.watchdogTimer.unref();
    }
  }

  async handleMqttMessage(topic: string, rawPayload: string): Promise<void> {
    const accepted = await this.processMqttMessage(topic, rawPayload);
    await this.onMessageDurable?.();
    if (accepted) this.status.messagesProcessed += 1;
  }

  private async processMqttMessage(topic: string, rawPayload: string): Promise<boolean> {
    this.status.lastMessageAt = new Date().toISOString();

    const parsedTopic = parseTelemetryTopic(topic, this.configuredTopicPattern);
    if (!parsedTopic.ok) {
      this.recordSafeDeadLetter({
        prefix: 'dlq-mqtt-topic',
        deviceId: null,
        measurementId: null,
        reason: `${parsedTopic.reason}: Rejected topic "${topic.slice(0, 128)}"`,
        rawPayload,
      });
      return false;
    }

    const topicDeviceId = parsedTopic.deviceId;
    let parsed: Record<string, unknown>;
    try {
      const candidate = JSON.parse(rawPayload) as unknown;
      if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
        this.recordSafeDeadLetter({
          prefix: 'dlq-mqtt-schema',
          deviceId: topicDeviceId,
          measurementId: null,
          reason: 'MQTT_INVALID_PAYLOAD_OBJECT',
          rawPayload,
        });
        return false;
      }
      parsed = candidate as Record<string, unknown>;
    } catch {
      this.recordSafeDeadLetter({
        prefix: 'dlq-mqtt-json',
        deviceId: topicDeviceId,
        measurementId: null,
        reason: `MQTT_MALFORMED_JSON on topic ${topic}`,
        rawPayload,
      });
      return false;
    }

    const measurementId =
      typeof parsed.measurementId === 'string' && parsed.measurementId.trim()
        ? parsed.measurementId.trim()
        : null;

    // Require payload.deviceId (if present) to match topic deviceId strictly
    const rawPayloadDeviceId =
      typeof parsed.deviceId === 'string' ? parsed.deviceId.trim() : undefined;
    if (rawPayloadDeviceId !== undefined && rawPayloadDeviceId.length > 0 && rawPayloadDeviceId !== topicDeviceId) {
      this.recordSafeDeadLetter({
        prefix: 'dlq-mqtt-mismatch',
        deviceId: topicDeviceId,
        measurementId,
        reason: `MQTT_TOPIC_DEVICE_MISMATCH: topic="${topicDeviceId}" payload="${rawPayloadDeviceId.slice(0, 64)}"`,
        rawPayload,
      });
      return false;
    }

    const device = this.db.getDevice(topicDeviceId);
    if (!device) {
      this.recordSafeDeadLetter({
        prefix: 'dlq-mqtt-unknown',
        deviceId: topicDeviceId,
        measurementId,
        reason: 'MQTT_UNKNOWN_DEVICE',
        rawPayload,
      });
      return false;
    }

    if (device.retiredAt || device.operationalStatus === 'DISABLED') {
      this.recordSafeDeadLetter({
        prefix: 'dlq-mqtt-disabled',
        deviceId: topicDeviceId,
        measurementId,
        reason: device.retiredAt ? 'MQTT_DEVICE_RETIRED' : 'MQTT_DEVICE_DISABLED',
        rawPayload,
      });
      return false;
    }

    if (device.protocol !== 'MQTT') {
      this.recordSafeDeadLetter({
        prefix: 'dlq-mqtt-proto',
        deviceId: topicDeviceId,
        measurementId,
        reason: `MQTT_DEVICE_PROTOCOL_MISMATCH: device uses "${device.protocol}"`,
        rawPayload,
      });
      return false;
    }

    if (device.mode !== 'PHYSICAL') {
      this.recordSafeDeadLetter({
        prefix: 'dlq-mqtt-mode',
        deviceId: topicDeviceId,
        measurementId,
        reason: `MQTT_DEVICE_NOT_PHYSICAL: device mode is "${device.mode}"`,
        rawPayload,
      });
      return false;
    }

    const deviceToken = typeof parsed.deviceToken === 'string' ? parsed.deviceToken.trim() : '';
    const devAuth = this.db.getDeviceWithCredentialHash(topicDeviceId);
    if (!devAuth || !deviceToken || !verifyDeviceCredential(deviceToken, devAuth.credentialHash)) {
      this.recordSafeDeadLetter({
        prefix: 'dlq-mqtt-auth',
        deviceId: topicDeviceId,
        measurementId,
        reason: 'MQTT_DEVICE_AUTH_FAILED',
        rawPayload,
      });
      return false;
    }

    // Never pass deviceToken or other secret keys into ingestTelemetry()
    const sanitizedPayload = stripSecretKeys(parsed) as unknown as TelemetryIngestPayload;
    const res = ingestTelemetry(this.db, {
      ...sanitizedPayload,
      deviceId: topicDeviceId,
      dataOrigin: 'REAL_SENSOR_DATA',
    });

    if (res.ok && res.measurement) {
      // A broker redelivery after a failed downstream commit is locally deduplicated.
      // Retry downstream persistence until it has succeeded in this worker process.
      if (!this.persistedMeasurementIds.has(res.measurement.id)) {
        await this.onTelemetryAccepted?.(res.measurement, res.createdAlerts ?? []);
        this.persistedMeasurementIds.add(res.measurement.id);
      }
      if (!res.deduplicated) return true;
    } else {
      this.status.deadLetters += 1;
    }
    return false;
  }

  getStatus(): MqttWorkerStatus {
    return { ...this.status };
  }

  async stop(): Promise<void> {
    this.started = false;
    this.status.running = false;
    if (this.watchdogTimer) {
      clearInterval(this.watchdogTimer);
      this.watchdogTimer = null;
    }
    if (this.client) {
      const activeClient = this.client;
      this.client = null;
      await new Promise<void>((resolve) => {
        activeClient.end(false, {}, () => resolve());
      });
    }
    if (this.status.configured) {
      this.status.status = 'DISCONNECTED';
    } else {
      this.status.status = 'MQTT_PROVIDER_NOT_CONFIGURED';
    }
  }
}
