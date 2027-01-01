import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validatePolygonClosure,
  validatePolygonVertexAddition,
} from './satelliteService';

test('allows a normal non-crossing polygon vertex sequence', () => {
  const vertices: Array<[number, number]> = [
    [23.70, 90.30],
    [23.70, 90.32],
    [23.72, 90.32],
  ];

  assert.deepEqual(
    validatePolygonVertexAddition(vertices, [23.72, 90.30]),
    { valid: true },
  );
  assert.deepEqual(validatePolygonClosure(vertices), { valid: true });
});

test('ignores duplicate consecutive map clicks instead of adding a zero-length edge', () => {
  const vertices: Array<[number, number]> = [
    [23.70, 90.30],
    [23.71, 90.31],
  ];

  assert.deepEqual(
    validatePolygonVertexAddition(vertices, [23.71, 90.31]),
    { valid: true, duplicate: true },
  );
});

test('rejects a new segment that crosses a non-adjacent existing edge', () => {
  const vertices: Array<[number, number]> = [
    [0, 0],
    [1, 1],
    [1, 0],
  ];

  const result = validatePolygonVertexAddition(vertices, [0, 1]);
  assert.equal(result.valid, false);
  if (!result.valid) assert.match(result.message, /cross an existing polygon edge/i);
});

test('rejects a closing edge that would cross an existing polygon edge', () => {
  // The open path is simple, but joining the final point to the first
  // would cross the vertical edge between the second and third vertices.
  const vertices: Array<[number, number]> = [
    [0, 0],
    [-1, 1],
    [1, 1],
    [-1, 2],
  ];

  assert.deepEqual(validatePolygonClosure(vertices), {
    valid: false,
    message: 'The final edge would cross another polygon edge. Undo the last corner and adjust the outline.',
  });
});
