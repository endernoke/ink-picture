import type { ImageProtocolName } from "../components/image/index.js";
import { useTerminalInfo } from "../InkPictureProvider.js";
import { getBestProtocol } from "../utils/getBestProtocol.js";

export default function useProtocol(
  specifiedProtocol?: ImageProtocolName,
): ImageProtocolName {
  const terminalInfo = useTerminalInfo();

  if (specifiedProtocol) {
    return specifiedProtocol;
  }

  if (!terminalInfo) {
    return "ascii";
  }

  return getBestProtocol(terminalInfo);
}
