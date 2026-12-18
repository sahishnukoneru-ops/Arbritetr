// "Hide pending pickup" chip on Home: drops open listings the owner marked as waiting for a pickup.
// Pure; shared by the browser and the tests.
export function hidePending(list, on) {
  return on ? (list || []).filter((l) => !(l && l.hold && l.status === 'open')) : (list || []);
}
