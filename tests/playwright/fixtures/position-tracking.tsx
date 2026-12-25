import { Box, type DOMElement, render, Text, useInput } from "ink";
import React, { memo, useRef, useState } from "react";
import usePosition, { type Position } from "../../../src/hooks/usePosition.js";

// Each key press changes the layout from a different place in the tree. Once
// things settle, the status line reports what the tracked element saw:
//
//   [key] col,row in appWidth x appHeight renders=N
//
// `renders` counts re-renders of the tracked element during the step.

function summarize(position: Position | undefined) {
  return position
    ? `${position.col},${position.row} in ${position.appWidth}x${position.appHeight}`
    : "none";
}

const probe = {
  renders: 0,
  position: undefined as Position | undefined,
};
const set: Record<string, (value: number) => void> = {};

// Memoized and takes no props, so it only re-renders because of its own state
const Tracked = memo(function Tracked() {
  const ref = useRef<DOMElement | null>(null);
  const [marginTop, setMarginTop] = useState(0);
  set.self = setMarginTop;

  const position = usePosition(ref);
  probe.renders++;
  probe.position = position;

  return <Box ref={ref} width={4} height={2} marginTop={marginTop} />;
});
const tracked = <Tracked />;

function Stateful({
  name,
  children,
}: {
  name: string;
  children: (value: number) => React.ReactNode;
}) {
  const [value, setValue] = useState(0);
  set[name] = setValue;
  return children(value);
}

const steps: Record<string, () => void> = {
  // The element's own state moves it
  s: () => set.self(2),
  // Its parent moves it, without re-rendering it
  p: () => set.parent(3),
  // Another branch of the tree, above it
  c: () => set.cousin(4),
  // The root component
  o: () => set.root(1),
  // A later sibling, which only changes the app height
  b: () => set.below(5),
  // A commit that moves nothing
  t: () => set.text(1),
  // Nothing at all: just report (used after a terminal resize)
  r: () => {},
  // Several changes in one tick
  m: () => {
    set.cousin(1);
    set.parent(1);
    set.root(3);
    set.below(0);
    set.self(0);
  },
  // A rapid series of changes
  q: () => {
    for (let i = 0; i < 10; i++) {
      setTimeout(() => set.cousin(i + 2), i * 5);
    }
  },
};

function App() {
  const [paddingTop, setPaddingTop] = useState(0);
  set.root = setPaddingTop;
  const [status, setStatus] = useState("__READY__");

  useInput((input) => {
    const step = steps[input];
    if (!step) return;

    const rendersBefore = probe.renders;
    step();
    setTimeout(() => {
      setStatus(
        `[${input}] ${summarize(probe.position)} renders=${probe.renders - rendersBefore}`,
      );
    }, 300);
  });

  return (
    <Box flexDirection="column" paddingTop={paddingTop}>
      <Box flexDirection="column">
        <Stateful name="cousin">{(n) => <Box height={n} />}</Stateful>
      </Box>
      <Stateful name="parent">
        {(n) => (
          <Box paddingLeft={n} paddingTop={n}>
            {tracked}
          </Box>
        )}
      </Stateful>
      <Stateful name="below">{(n) => <Box height={n} />}</Stateful>
      <Stateful name="text">{(n) => <Text>x{n}</Text>}</Stateful>
      <Text>{status}</Text>
    </Box>
  );
}

render(<App />, { concurrent: process.argv.includes("--concurrent") });
