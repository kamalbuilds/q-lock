import * as ml from "xlayer-pqc/ml-dsa";
import * as slh from "xlayer-pqc/slh-dsa";

// Plain functions so the worker and the tests run the same code. Secret keys live only inside one call.

export function signMl(seed: Uint8Array, digest: Uint8Array): Uint8Array {
  const { secretKey } = ml.keygenFromSeed(seed);
  try {
    return ml.sign(secretKey, digest);
  } finally {
    secretKey.fill(0);
  }
}

export function signSlh(seed: Uint8Array, digest: Uint8Array): Uint8Array {
  const { secretKey } = slh.keygenFromSeed(seed);
  try {
    return slh.sign(secretKey, digest);
  } finally {
    secretKey.fill(0);
  }
}
