import { Box, render } from "ink";
import React, { useEffect, useState } from "react";
import Image, { ImageProtocolName, TerminalInfoProvider } from "../../../src";
import { parseArgs } from "./utils.js";

const parsed = parseArgs(process.argv.slice(2));
const imagePath = (parsed.src as string) || "";
const protocol = (parsed.protocol as string) || "sixel";

// Grows on its own, so the image moves without re-rendering.
function GrowingSpacer({ to }: { to: number }) {
  const [height, setHeight] = useState(0);

  useEffect(() => {
    const timeout = setTimeout(() => setHeight(to), 2000);
    return () => clearTimeout(timeout);
  }, [to]);

  return <Box height={height} />;
}

export function App() {
  setInterval(() => {}, 10000);

  return (
    <TerminalInfoProvider>
      <Box flexDirection="column">
        <GrowingSpacer to={3} />
        <Image
          src={imagePath}
          width={4}
          height={2}
          protocol={protocol as ImageProtocolName}
        />
        <GrowingSpacer to={2} />
      </Box>
    </TerminalInfoProvider>
  );
}

render(<App />);
