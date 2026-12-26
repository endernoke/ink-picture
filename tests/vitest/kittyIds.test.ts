import { afterEach, describe, expect, it, vi } from "vitest";
import { acquireKittyId, releaseKittyId } from "../../src/utils/kittyIds.js";

describe("kittyIds", () => {
  const acquired: number[] = [];
  const acquire = () => {
    const id = acquireKittyId();
    acquired.push(id);
    return id;
  };

  afterEach(() => {
    vi.restoreAllMocks();
    for (const id of acquired.splice(0)) releaseKittyId(id);
  });

  it("never returns an ID that is in use", () => {
    const random = vi.spyOn(Math, "random");
    random.mockReturnValueOnce(0.5);
    const first = acquire();

    random.mockReturnValueOnce(0.5).mockReturnValueOnce(0.25);
    const second = acquire();

    expect(second).not.toBe(first);
    expect(random).toHaveBeenCalledTimes(3);
  });

  it("makes a released ID available again", () => {
    const random = vi.spyOn(Math, "random").mockReturnValue(0.5);
    const first = acquire();
    releaseKittyId(first);
    expect(acquire()).toBe(first);
    expect(random).toHaveBeenCalledTimes(2);
  });

  it("ignores releasing an ID that is not in use", () => {
    expect(() => releaseKittyId(1 << 20)).not.toThrow();
  });
});
