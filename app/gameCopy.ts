/**
 * 화면 문구와, 넓은 화면(`MafiaGame`)·휴대폰 화면(`PhoneTable`)이 함께 쓰는 작은 도우미.
 *
 * 규칙은 판정하지 않는다 — 누구를 고를 수 있는지는 뷰모델이 이미 정해서 준다.
 */

import type { Faction, RoleId } from "@/lib/rules/types";
import type { FlowAction, Requirement } from "@/lib/flow/types";
import type { ViewModel } from "@/lib/flow/viewModel";

export interface RoleCopy {
  name: string;
  factionName: string;
  symbol: string;
  description: string;
  ability: string;
}

export const ROLE_COPY: Record<RoleId, RoleCopy> = {
  citizen: {
    name: "시민",
    factionName: "시민 진영",
    symbol: "C",
    description: "능력은 없습니다. 대신 낮의 두 표가 당신의 무기입니다.",
    ability: "밤에는 방에서 복도 소리를 듣습니다. 낮에는 지목과 생사 투표에 모두 참여합니다.",
  },
  police: {
    name: "경찰",
    factionName: "시민 진영",
    symbol: "P",
    description: "밤마다 한 사람의 정체를 확인해 원탁의 판단을 이끄세요.",
    ability: "밤에 한 명을 검사합니다. 결과는 누가 검사했는지 숨긴 채 모두에게 공개됩니다.",
  },
  doctor: {
    name: "의사",
    factionName: "시민 진영",
    symbol: "D",
    description: "누가 노려질지 읽어내면 밤을 통째로 무효로 만들 수 있습니다.",
    ability: "밤에 한 명을 지켜 그 밤의 살해와 폭발 피해를 막습니다. 자신도 지킬 수 있습니다.",
  },
  mafia: {
    name: "마피아",
    factionName: "마피아 진영",
    symbol: "M",
    description: "밤에 한 명을 지우고, 아침에는 남의 얼굴을 뒤집어쓰세요.",
    ability: "밤에 한 명을 즉사시킵니다. 아침에 변신하면 처형 표가 흉내낸 시민에게 흘러갑니다.",
  },
  bomber: {
    name: "폭탄마",
    factionName: "마피아 진영",
    symbol: "B",
    description: "조용히 죽이는 대신 터집니다. 정보를 내주고 판을 압박하세요.",
    ability:
      "후보 3명을 고르고 그중 1명을 찍습니다. 찍힌 사람은 즉사, 나머지는 상처를 입습니다. 게임당 2회.",
  },
  sniper: {
    name: "스나이퍼",
    factionName: "마피아 진영",
    symbol: "S",
    description: "페이즈에 묶이지 않는 단 한 발. 판을 끊을 순간을 고르세요.",
    ability: "밤이든 낮이든, 변론 중에도 쏠 수 있습니다. 게임당 1발이며 의사 보호를 무시합니다.",
  },
  cultleader: {
    name: "교주",
    factionName: "교주 진영",
    symbol: "L",
    description: "죽이지 않고 갈아치웁니다. 두 명만 남기면 당신의 승리입니다.",
    ability: "짝수 밤마다 한 명을 사제로 전향시킵니다. 사제는 원래 역할을 유지한 채 편이 바뀝니다.",
  },
};

export const PHASE_COPY: Record<
  string,
  { title: string; kicker: string; description: string; icon: string }
> = {
  night: {
    title: "깊은 밤",
    kicker: "사회자가 직업을 부릅니다",
    description: "호출을 받은 직업만 방에서 나와 능력을 씁니다.",
    icon: "N",
  },
  dawn: {
    title: "새벽",
    kicker: "사건 공개",
    description: "지난밤에 벌어진 일이 공개됩니다.",
    icon: "D",
  },
  morning: {
    title: "아침",
    kicker: "가면의 시간",
    description: "마피아가 시민의 얼굴을 뒤집어쓸 수 있습니다.",
    icon: "M",
  },
  day: {
    title: "낮 토론과 지목",
    kicker: "진실과 거짓",
    description: "의심을 말하고, 법정에 세울 한 명을 지목하세요.",
    icon: "T",
  },
  trial: {
    title: "재판",
    kicker: "변론과 생사",
    description: "피고의 변론을 듣고 살릴지 죽일지 정합니다.",
    icon: "V",
  },
  dusk: {
    title: "해질녘",
    kicker: "하루가 닫힙니다",
    description: "변신이 풀리고 다음 밤으로 넘어갑니다.",
    icon: "S",
  },
  ended: {
    title: "게임 종료",
    kicker: "최종 결과",
    description: "도시의 운명이 결정되었습니다.",
    icon: "E",
  },
};

export const FACTION_NAME: Record<Faction, string> = {
  citizen: "시민 진영",
  mafia: "마피아 진영",
  cult: "교주 진영",
};

export const REQUIREMENT_COPY: Record<Requirement["kind"], { title: string; hint: string; verb: string }> = {
  "night-kill": { title: "밤 살해", hint: "죽일 한 명을 고르세요. 즉사입니다.", verb: "이 사람을 죽인다" },
  "night-bomb": {
    title: "폭발",
    hint: "후보를 고른 뒤, 그중 터뜨릴 한 명을 찍으세요. 나머지 후보는 상처를 입습니다.",
    verb: "이 사람을 찍는다",
  },
  investigate: { title: "검사", hint: "정체를 확인할 한 명을 고르세요.", verb: "이 사람을 검사한다" },
  protect: { title: "보호", hint: "그 밤의 피해를 막아 줄 한 명을 고르세요.", verb: "이 사람을 지킨다" },
  convert: { title: "포교", hint: "사제로 전향시킬 한 명을 고르세요.", verb: "이 사람을 포교한다" },
  listen: {
    title: "복도 소리 듣기",
    hint: "능력은 없습니다. 방문에 귀를 대고 오늘 밤 몇 개의 직업이 불렸는지 셉니다.",
    verb: "귀를 기울인다",
  },
  disguise: { title: "변신", hint: "오늘 아침 남의 얼굴을 뒤집어쓸지 정하세요.", verb: "변신한다" },
  nominate: { title: "지목 투표", hint: "법정에 세울 한 명을 고르세요.", verb: "이 사람을 지목한다" },
  verdict: { title: "생사 투표", hint: "피고를 죽일지 살릴지 정하세요.", verb: "" },
};

export const TARGETING: readonly Requirement["kind"][] = [
  "night-kill",
  "night-bomb",
  "investigate",
  "protect",
  "convert",
  "nominate",
];

/** 지금 누를 수 있는 좌석. 규칙이 정한 합법 대상만 통과시킨다. */
export function selectableIds(view: ViewModel, snipeMode: boolean): readonly string[] {
  if (snipeMode) return view.snipeTargetIds;
  const targeting = view.myRequirements.find((r) => TARGETING.includes(r.kind));
  if (!targeting) return [];
  return view.legalTargetIds[targeting.kind] ?? [];
}

/** 지금 골라야 하는 사람 수. 폭탄 후보만 여러 명이고 나머지는 한 명이다. */
export function pickLimit(view: ViewModel, snipeMode: boolean): number {
  if (snipeMode) return 1;
  const bomb = view.myRequirements.some((r) => r.kind === "night-bomb");
  return bomb ? Math.min(3, (view.legalTargetIds["night-bomb"] ?? []).length) : 1;
}

/** 한 명을 고르는 제출을 행동으로 옮긴다. 한 명으로 끝나지 않는 제출이면 null. */
export function singleTargetAction(
  kind: Requirement["kind"],
  actorId: string,
  targetId: string,
): FlowAction | null {
  switch (kind) {
    case "night-kill":
    case "investigate":
    case "protect":
    case "convert":
    case "nominate":
      return { type: kind, actorId, targetId };
    default:
      return null;
  }
}
