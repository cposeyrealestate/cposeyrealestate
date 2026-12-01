import test from 'node:test';
import assert from 'node:assert/strict';
import { initBookingRedirect } from '../src/lib/booking-redirect.mjs';

function setup(options = {}, analytics = null) {
  let listener; let timeout; const redirects = []; const events = []; const frameWindow = {};
  let frame = null;
  initBookingRedirect({ querySelector: () => frame }, {
    addEventListener: (name, fn) => { assert.equal(name, 'message'); listener = fn; },
    location: { assign: value => redirects.push(value) },
    plausible: analytics ? (name, options) => { events.push({ name, options }); analytics(options); } : undefined,
    setTimeout: fn => { timeout = fn; return 1; },
    clearTimeout: () => { timeout = null; },
  }, options);
  const event = { origin: 'https://tidycal.com', source: frameWindow, data: { event: 'bookingComplete', data: { booking: { id: 123, booking_type_id: 1656759 } } } };
  return { redirects, events, expire: () => timeout?.(), event, send: e => listener(e), load: () => { frame = { contentWindow: frameWindow }; } };
}

test('only a confirmed booking from the loaded relocation calendar redirects home, once', () => {
  const s = setup(); s.send(s.event); assert.deepEqual(s.redirects, []);
  s.load(); s.send(s.event); s.send(s.event); assert.deepEqual(s.redirects, ['/']);
});

test('unrelated windows, origins, resize events, and incomplete or different bookings cannot redirect', () => {
  const s = setup(); s.load();
  for (const e of [
    { ...s.event, origin: 'https://tidycal.com.example.com' },
    { ...s.event, source: {} },
    { ...s.event, data: null },
    { ...s.event, data: { event: 'resize', data: s.event.data.data } },
    { ...s.event, data: { event: 'bookingComplete', data: { booking: {} } } },
    { ...s.event, data: { event: 'bookingComplete', data: { booking: { id: 123, booking_type_id: 999 } } } },
  ]) s.send(e);
  assert.deepEqual(s.redirects, []);
});


test('confirmed embedded booking sends only its classification, waits for analytics, and redirects once', () => {
  let callback;
  const s = setup({}, options => { callback = options.callback; }); s.load();
  s.send({ ...s.event, origin: 'https://tidycal.com.evil.example' });
  assert.equal(s.events.length, 0);
  s.send(s.event); s.send(s.event);
  assert.equal(s.events.length, 1);
  assert.equal(s.events[0].name, 'Lead Submitted');
  assert.deepEqual(s.events[0].options.props, { form: 'tidycal-booking' });
  assert.deepEqual(s.redirects, []);
  callback(); callback(); s.expire();
  assert.deepEqual(s.redirects, ['/']);
});

test('blocked analytics times out and a late callback cannot redirect twice', () => {
  let callback;
  const s = setup({}, options => { callback = options.callback; }); s.load(); s.send(s.event);
  s.expire(); callback();
  assert.deepEqual(s.redirects, ['/']);
});

test('analytics failure does not prevent returning home', () => {
  const s = setup({}, () => { throw new Error('Tracker unavailable'); }); s.load(); s.send(s.event);
  assert.deepEqual(s.redirects, ['/']);
});

test('homepage and contact embeds count confirmations without navigating away', () => {
  const s = setup({ redirect: false }, options => options.callback()); s.load(); s.send(s.event); s.send(s.event);
  assert.equal(s.events.length, 1);
  assert.deepEqual(s.redirects, []);
});
