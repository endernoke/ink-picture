import { Box, render, Text, useInput } from "ink";
import React, { useState } from "react";
import Image, { TerminalInfoProvider } from "../../../src";
import { parseArgs } from "./utils.js";

const parsed = parseArgs(process.argv.slice(2));
const imagePath = (parsed.src as string) || "";
const gapMs = parseInt(parsed.gap as string, 10) || 0;

// Output above the app, so a misplaced image has somewhere wrong to land
for (let i = 0; i < 5; i++) {
  console.log(`before ${i}`);
}

// Created once, so re-rendering the app does not re-render the image
const image = <Image src={imagePath} width={4} height={2} protocol="sixel" />;

// A sixel image on the first row of the app, with space below it that grows:
//   g: grow, then grow again `--gap` milliseconds later
//   m: grow once (the image's distance from the bottom changes)
//   t: change the text only
//   u: unmount the image
function App() {
  const [below, setBelow] = useState(0);
  const [label, setLabel] = useState(0);
  const [shown, setShown] = useState(true);

  useInput((input) => {
    if (input === "g") {
      setBelow(3);
      setTimeout(() => setBelow(6), gapMs);
    } else if (input === "m") {
      setBelow((n) => n + 3);
    } else if (input === "t") {
      setLabel((n) => n + 1);
    } else if (input === "u") {
      setShown(false);
    }
  });

  return (
    <TerminalInfoProvider>
      <Box flexDirection="column">
        {shown ? image : <Box width={4} height={2} />}
        <Box height={below} />
        <Text>label{label}</Text>
        <Text>__READY__</Text>
      </Box>
    </TerminalInfoProvider>
  );
}

render(<App />);
