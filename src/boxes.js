import { monthOf } from "./format.js";

// `start` is what a box held when it was typed in, and like `yield` it never passed through the month's money.
export const SIGNS = { start: 1, put: 1, yield: 1, take: -1 };
const sumOf = (moves, kind) => moves.filter((move) => move.kind === kind).reduce((all, { cents }) => all + cents, 0);

// A box with what its moves add up to, the newest move first and the starting value last.
export function fillBox(box, moves) {
  const own = moves.filter((move) => move.box === box.id);
  const isStart = ({ kind }) => Number(kind === "start");
  return {
    ...box, cents: own.reduce((all, { kind, cents }) => all + SIGNS[kind] * cents, 0), yieldCents: sumOf(own, "yield"),
    moves: own.sort((a, b) => isStart(a) - isStart(b) || b.date.localeCompare(a.date))
  };
}

// What left the month's money for the boxes, and what came back. A deleted box keeps its moves, so past months stay as they were.
export function movedIn(moves, month) {
  const own = moves.filter(({ date }) => monthOf(date) === month);
  return { putCents: sumOf(own, "put"), takeCents: sumOf(own, "take") };
}

// A goal with boxes holds what they hold, and one without any keeps the value typed in it.
export function fillGoal(goal, boxes) {
  const own = boxes.filter((box) => box.goal === goal.id);
  return own.length ? { ...goal, savedCents: own.reduce((all, { cents }) => all + cents, 0) } : goal;
}
