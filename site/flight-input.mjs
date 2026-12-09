// Convert keyboard, touchscreen joystick and operator-console inputs to
// one normalized flight command. Positive pitch always means climb.
export function resolveFlightInput({
  keys = {},
  stick = { x: 0, y: 0 },
  operator = { turn: 0, pitch: 0 },
  operatorMode = false,
  engineOn = true,
  fuel = 100,
  boostHeld = false,
} = {}) {
  let turn = 0;
  let pitch = 0;

  if (keys.KeyA || keys.ArrowLeft) turn -= 1;
  if (keys.KeyD || keys.ArrowRight) turn += 1;
  if (keys.KeyW || keys.ArrowUp) pitch += 1;
  if (keys.KeyS || keys.ArrowDown) pitch -= 1;

  // Screen Y grows downward; invert it so pushing the stick up means climb.
  turn += Number(stick.x) || 0;
  pitch -= Number(stick.y) || 0;

  if (operatorMode) {
    turn += Number(operator.turn) || 0;
    pitch += Number(operator.pitch) || 0;
  }

  const boost = !!(keys.ShiftLeft || keys.ShiftRight || boostHeld) && engineOn && fuel > 0;
  return {
    turn: Math.max(-1, Math.min(1, turn)),
    pitch: Math.max(-1, Math.min(1, pitch)),
    boost,
  };
}
