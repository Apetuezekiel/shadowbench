// Test agent: always picks candidate 1 and names them.
export default function decide(c) {
  return { pick: 1, reason: `${c.candidates[0].name} is first in rule order.` };
}
