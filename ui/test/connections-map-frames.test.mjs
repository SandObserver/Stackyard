import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mount } from './connections-map-mount.mjs';

const POINT = { services: [{ id: 'vpn', kind: 'point', lat: 52.5, lng: 13.4, name: 'VPN' }] };

for (const dpr of [1, 1.5, 2]) {
  test(`at ${dpr}x a point service is drawn once and no loop runs`, async () => {
    const map = await mount({ dpr });
    try {
      map.render(POINT);
      map.runFrames();
      assert.ok(map.painted().length > 0, 'the refresh paints');
      assert.equal(map.frames.size, 0, 'a frame is still pending');
      const drawn = map.painted();
      map.runFrames(1000);
      assert.equal(map.painted(), drawn, 'the map painted again with nothing new');
    } finally {
      map.restore();
    }
  });
}

test('repeated polls and resizes leave no frame pending', async () => {
  const map = await mount();
  try {
    for (let i = 0; i < 5; i++) {
      map.render(POINT);
      map.resize();
    }
    assert.ok(map.frames.size <= 1, `${map.frames.size} frames pending at once`);
    map.runFrames();
    assert.equal(map.frames.size, 0);
  } finally {
    map.restore();
  }
});

test('off screen, a refresh still paints once', async () => {
  const map = await mount({ onScreen: false });
  try {
    map.render(POINT);
    map.runFrames();
    assert.ok(map.painted().length > 0);
    assert.equal(map.frames.size, 0);
  } finally {
    map.restore();
  }
});

test('a resize redraws the map dots', async () => {
  const map = await mount();
  try {
    map.render(POINT);
    map.runFrames();
    const once = map.dotsDrawn();
    assert.ok(once > 1000, 'the first frame draws the map');
    map.resize();
    map.runFrames();
    assert.ok(map.dotsDrawn() > once);
  } finally {
    map.restore();
  }
});
