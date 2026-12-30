import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MIN_FORECAST_SAMPLES,
  computeProbabilisticForecast,
  inferStepMinutes,
  type HistoricalSample,
} from './forecastEngine';

function buildHourlySeries(count: number, startVal = 20, slope = 0.25): HistoricalSample[] {
  const baseMs = Date.UTC(2026, 11, 20, 0, 0, 0);
  const out: HistoricalSample[] = [];
  for (let i = 0; i < count; i += 1) {
    out.push({
      timestamp: new Date(baseMs + i * 3600_000).toISOString(),
      value: Number((startVal + i * slope + Math.sin(i / 3) * 1.2).toFixed(2)),
    });
  }
  return out;
}

test('computeProbabilisticForecast requires at least 15 valid observations', () => {
  const tooShort = buildHourlySeries(MIN_FORECAST_SAMPLES - 1);
  assert.throws(
    () =>
      computeProbabilisticForecast(tooShort, {
        seriesId: 's1',
        label: 'Test Series',
        parameter: 'pm25',
        unit: 'ug/m3',
      }),
    /at least 15 validated historical samples/i,
  );
});

test('inferStepMinutes detects hourly cadence accurately', () => {
  const samples = buildHourlySeries(20);
  assert.equal(inferStepMinutes(samples), 60);
});

test('computeProbabilisticForecast generates monotonic timestamps, non-negative bounds, and expanding uncertainty', () => {
  const samples = buildHourlySeries(48, 22, 0.2);
  const result = computeProbabilisticForecast(samples, {
    seriesId: 'dhaka-pm25',
    label: 'Dhaka PM2.5',
    parameter: 'pm25',
    unit: 'ug/m3',
    horizonSteps: 24,
    nonNegative: true,
  });

  assert.equal(result.steps.length, 24);
  assert.equal(result.metrics.sampleCount, 48);
  assert.ok(result.metrics.rmse >= 0);
  assert.ok(result.metrics.mae >= 0);
  assert.equal(result.metrics.trendDirection, 'RISING');

  const first = result.steps[0];
  const last = result.steps[result.steps.length - 1];
  assert.ok(first.lower95 >= 0);
  assert.ok(first.lower95 <= first.lower80);
  assert.ok(first.lower80 <= first.point);
  assert.ok(first.point <= first.upper80);
  assert.ok(first.upper80 <= first.upper95);

  // Expanding interval at longer lead time
  const firstSpread = first.upper95 - first.lower95;
  const lastSpread = last.upper95 - last.lower95;
  assert.ok(lastSpread > firstSpread);
  assert.ok(Date.parse(last.timestamp) > Date.parse(first.timestamp));
});
