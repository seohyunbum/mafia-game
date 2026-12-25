/**
 * 휴대폰 화면의 약속. 화면 그림은 여기서 볼 수 없으므로, 어긋나면 조용히 망가지는 것만 본다.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { pickLimit, selectableIds } from "../../app/gameCopy.ts";
import type { ViewModel } from "../../lib/flow/viewModel.ts";

const css = readFileSync(new URL("../../app/phone.css", import.meta.url), "utf8");
const table = readFileSync(new URL("../../app/PhoneTable.tsx", import.meta.url), "utf8");

test("휴대폰 판정 조건이 화면 코드와 스타일에서 같다", () => {
  const query = /const PHONE_QUERY = "([^"]+)"/.exec(table)?.[1];
  assert.ok(query, "PHONE_QUERY 를 찾지 못했다");
  assert.ok(css.includes(`@media ${query} {`), `phone.css 에 같은 조건이 없다: ${query}`);
});

test("phone.css 는 넓은 화면의 요소를 건드리지 않는다", () => {
  const outside = css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    // @media 블록을 통째로 걷어내면 조건 없이 늘 적용되는 규칙만 남는다
    .replace(/@media[^{]+\{(?:[^{}]*\{[^{}]*\})*\s*\}/g, "");
  const selectors = [...outside.matchAll(/([^{}]+)\{[^{}]*\}/g)].flatMap((m) =>
    (m[1] ?? "").split(",").map((one) => one.trim()),
  );
  assert.ok(selectors.length > 30, `규칙을 제대로 읽지 못했다 (${selectors.length}개)`);
  assert.deepEqual(
    selectors.filter((one) => !one.startsWith(".phone-")),
    [],
  );
});

function viewWith(kind: "nominate" | "night-bomb", pool: string[]): ViewModel {
  return {
    myRequirements: [{ actorId: "p1", kind, optional: false }],
    legalTargetIds: { [kind]: pool },
    snipeTargetIds: ["p9"],
  } as unknown as ViewModel;
}

test("고르는 수 — 폭탄 후보만 여러 명이고, 저격 중에는 언제나 한 명이다", () => {
  assert.equal(pickLimit(viewWith("nominate", ["p2", "p3", "p4", "p5"]), false), 1);
  assert.equal(pickLimit(viewWith("night-bomb", ["p2", "p3", "p4", "p5"]), false), 3);
  assert.equal(pickLimit(viewWith("night-bomb", ["p2", "p3"]), false), 2);
  assert.equal(pickLimit(viewWith("night-bomb", ["p2", "p3", "p4"]), true), 1);
  assert.deepEqual(selectableIds(viewWith("night-bomb", ["p2"]), true), ["p9"]);
});
