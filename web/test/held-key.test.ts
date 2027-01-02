import assert from "node:assert/strict";
import { test } from "node:test";
import { Activity, type ActivityProps, act, createElement } from "react";
// @ts-expect-error the package ships no types
import { create } from "react-test-renderer";
import { onlyPasted, useHeldKey } from "../app/lock/held-key.ts";
import { createSeeds, publicKeys } from "../lib/vault/keys.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

test("leaving the wizard and coming back keeps Lock off until the key file is opened again", async () => {
  let key!: ReturnType<typeof useHeldKey>;
  const Wizard = () => {
    key = useHeldKey();
    return createElement("button", { disabled: !key.tested }, "Lock");
  };
  // what Next does to a page that is left and returned to
  const page = (mode: "visible" | "hidden") => createElement(Activity, { mode } as ActivityProps, createElement(Wizard));
  let root: { update(e: unknown): void; root: { findByType(t: string): { props: { disabled: boolean } } } } | undefined;
  const show = (mode: "visible" | "hidden") => act(async () => (root ? root.update(page(mode)) : (root = create(page(mode)))));
  const off = () => root!.root.findByType("button").props.disabled;
  const open = async () => {
    const seeds = createSeeds();
    await act(async () => key.hold(seeds, publicKeys(seeds), { name: "qlock.json", text: "{}" }, true));
    assert.equal(off(), true, "neither is confirmed yet");
    await act(async () => key.mark({ copied: true }));
    assert.equal(off(), true, "a copy without the passphrase opens nothing");
    await act(async () => key.mark({ written: true }));
    return seeds;
  };

  await show("visible");
  assert.equal(off(), true);
  const first = await open();
  assert.equal(off(), false);

  await show("hidden");
  assert.ok(first.ml.every((b) => b === 0) && first.slh.every((b) => b === 0), "seeds are wiped on leaving");
  await show("visible");
  assert.equal(off(), true, "Lock must not be on with a wiped key");
  assert.equal(key.seeds.current, null);
  assert.equal(key.keys, null);
  assert.deepEqual([key.mode, key.left], ["old", true]);

  await open();
  assert.equal(off(), false);
  assert.ok(key.seeds.current!.ml.some((b) => b !== 0));
});

test("text pasted back into the page that made the key does not prove it was saved", async () => {
  let key!: ReturnType<typeof useHeldKey>;
  const Wizard = () => ((key = useHeldKey()), null);
  await act(async () => void create(createElement(Wizard)));
  const [made, old] = [createSeeds(), createSeeds()].map((s) => ({ seeds: s, pk: publicKeys(s) }));
  await act(async () => key.hold(made.seeds, made.pk, { name: "qlock.json", text: "{}" }, false));
  assert.equal(onlyPasted(made.pk, null), true);
  assert.equal(onlyPasted(made.pk, "qlock.json"), false, "a file is a copy");
  await act(async () => key.hold(old.seeds, old.pk, { name: "qlock.json", text: "{}", pasted: true }, true));
  assert.equal(onlyPasted(old.pk, null), false, "a key from an earlier visit had to come from somewhere");
});
