"use client";

/**
 * 휴대폰용 원탁. 화면 전체가 **스크롤 없이 한 장**이다.
 *
 *   머리줄 → 내 역할 한 줄 → 좌석 12칸 → 방금 있었던 일 → **지금 할 일(항상 보임)**
 *
 * 넓은 화면을 그대로 세로로 쌓으면 길이가 1,700px 이 되고, 지금 눌러야 하는 버튼이 맨 아래에
 * 묻힌다. 그래서 할 일 칸은 어떤 창을 열어도 덮지 않는다.
 *
 * `MafiaGame` 과 똑같이 뷰모델만 읽고, 규칙은 판정하지 않는다. 모양은 `phone.css` 에 있다.
 */

import { useState, useSyncExternalStore, type ReactNode } from "react";

import type { FlowAction, Requirement } from "@/lib/flow/types";
import { displayNameIn, type SeatView, type ViewModel } from "@/lib/flow/viewModel";
import {
  FACTION_NAME,
  PHASE_COPY,
  pickLimit,
  ROLE_COPY,
  selectableIds,
  singleTargetAction,
  TARGETING,
} from "./gameCopy";

/** 세로로 든 휴대폰, 그리고 옆으로 눕힌 휴대폰. `phone.css` 의 조건과 같은 값이다. */
const PHONE_QUERY = "(max-width: 620px), (max-width: 960px) and (max-height: 480px)";

function subscribePhone(onChange: () => void): () => void {
  const query = window.matchMedia(PHONE_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

export function usePhoneLayout(): boolean {
  return useSyncExternalStore(
    subscribePhone,
    () => window.matchMedia(PHONE_QUERY).matches,
    () => false,
  );
}

const PHASE_SIGN: Record<string, string> = {
  night: "🌙",
  dawn: "🌅",
  morning: "☀️",
  day: "💬",
  trial: "⚖️",
  dusk: "🌆",
  ended: "🏁",
};

/** 사람을 고르는 제출의 안내. `verb` 는 버튼에 이름과 함께 붙는다 — "은우 님을 검사한다". */
const TARGET_TASK: Partial<Record<Requirement["kind"], { title: string; hint: string; verb: string }>> = {
  "night-kill": { title: "오늘 밤 죽일 1명을 고르세요", hint: "위에서 사람을 누르세요.", verb: "죽인다" },
  investigate: {
    title: "정체를 알아볼 1명을 고르세요",
    hint: "마피아팀인지 아닌지 알 수 있습니다.",
    verb: "검사한다",
  },
  protect: {
    title: "오늘 밤 지켜 줄 1명을 고르세요",
    hint: "나를 골라도 됩니다.",
    verb: "지킨다",
  },
  convert: {
    title: "내 편으로 만들 1명을 고르세요",
    hint: "그 사람은 사제가 되어 나와 함께 이깁니다.",
    verb: "사제로 만든다",
  },
  nominate: {
    title: "재판에 세울 1명을 고르세요",
    hint: "표를 가장 많이 받은 사람이 재판을 받습니다.",
    verb: "재판에 세운다",
  },
};

function isOver(view: ViewModel): boolean {
  return view.winner !== null || view.phase === "ended";
}

type SheetName = "role" | "log" | null;

/** 어디까지 봤는지. 사건(feed)과 대화(messages)는 뒤에만 붙으므로 개수면 충분하다. */
interface ReadMark {
  readonly feed: number;
  readonly messages: number;
}

interface NewsLine {
  readonly id: string;
  /** 말한 사람. 사건이면 null */
  readonly speaker: string | null;
  readonly text: string;
}

export function PhoneTable({
  view,
  picked,
  onPick,
  setPicked,
  talk,
  setTalk,
  snipeMode,
  setSnipeMode,
  onAct,
  onStep,
  onShowResult,
  onExit,
  error,
  roomCode,
}: {
  view: ViewModel;
  picked: readonly string[];
  onPick: (id: string) => void;
  setPicked: (ids: string[]) => void;
  talk: string;
  setTalk: (value: string) => void;
  snipeMode: boolean;
  setSnipeMode: (value: boolean) => void;
  onAct: (action: FlowAction) => void;
  onStep: () => void;
  /** 끝난 판을 둘러보다가 결과 창으로 돌아간다 */
  onShowResult: () => void;
  onExit: () => void;
  error: string | null;
  roomCode: string | null;
}) {
  const [sheet, setSheet] = useState<SheetName>(null);
  const [leaving, setLeaving] = useState(false);
  /** 기록 창을 마지막으로 연 자리. 새 글 개수를 셀 때 쓴다. */
  const [readMark, setReadMark] = useState<ReadMark>({ feed: 0, messages: 0 });

  /**
   * 단계가 바뀔 때마다, 바뀌기 **직전**까지의 개수를 기준으로 삼는다. 그 뒤에 생긴 것이
   * "방금 있었던 일" 이다. "다음으로" 를 누를 때 재면 온라인 참가자(누를 버튼이 없다)는
   * 영영 기준이 바뀌지 않는다.
   */
  const stage = `${view.day}-${view.phase}-${view.nightStepIndex}`;
  const now: ReadMark = { feed: view.feed.length, messages: view.messages.length };
  const [track, setTrack] = useState(() => ({
    stage,
    base: { feed: Math.max(0, now.feed - 8), messages: Math.max(0, now.messages - 8) },
    latest: now,
  }));
  if (track.stage !== stage) {
    setTrack({ stage, base: track.latest, latest: now });
  } else if (track.latest.feed !== now.feed || track.latest.messages !== now.messages) {
    setTrack({ ...track, latest: now });
  }

  /** 방금 무엇을 골랐는지 알려 주는 말. 단계가 바뀌면 저절로 사라진다. */
  const [done, setDone] = useState<{ stage: string; text: string | null } | null>(null);

  const phase = PHASE_COPY[view.phase] ?? PHASE_COPY["ended"]!;
  const role = ROLE_COPY[view.self.roleId];
  const news = collectNews(view, track.base);
  const unread = collectNews(view, {
    feed: Math.max(track.base.feed, readMark.feed),
    messages: Math.max(track.base.messages, readMark.messages),
  }).length;

  const canTalk = view.phase === "day" && !view.spectating;

  const act = (action: FlowAction) => {
    setDone({ stage, text: doneText(view, action) });
    onAct(action);
  };
  const step = () => {
    setSheet(null);
    onStep();
  };
  const openLog = () => {
    setReadMark(now);
    setSheet("log");
  };
  const closeSheet = () => {
    setReadMark(now);
    setSheet(null);
  };

  return (
    <div className="phone-table">
      <header className="phone-head">
        <p className="phone-phase">
          <span aria-hidden="true">{PHASE_SIGN[view.phase] ?? ""}</span>
          <strong>
            {view.day}일차 · {phase.title}
          </strong>
        </p>
        <span className="phone-alive">{view.seats.filter((seat) => seat.alive).length}명 생존</span>
        <button type="button" className="phone-exit" onClick={() => setLeaving(true)}>
          나가기
        </button>
      </header>

      <div className="phone-stage">
        <button type="button" className="phone-role" onClick={() => setSheet("role")}>
          <span className="phone-role-label">내 역할</span>
          <strong>{role.name}</strong>
          <span className="phone-role-faction" data-faction={view.self.faction}>
            {FACTION_NAME[view.self.faction]}
          </span>
          <span className="phone-role-more">자세히 ▾</span>
        </button>

        <PhoneSeats view={view} picked={picked} snipeMode={snipeMode} onPick={onPick} />

        <section className="phone-news" aria-label="방금 있었던 일">
          <button type="button" className="phone-news-head" onClick={openLog}>
            <span>방금 있었던 일</span>
            <span className="phone-news-more">
              {canTalk ? "말하기 · 기록 보기" : "기록 모두 보기"}
              {unread > 0 ? <b className="phone-badge">새 글 {unread}</b> : null}
            </span>
          </button>
          {/* 단계가 바뀌면 목록을 새로 만들어 맨 위부터 읽게 한다 */}
          <ul key={stage} className="phone-news-list">
            {news.length > 0 ? (
              news.map((line) => (
                <li key={line.id} className={line.speaker === null ? "is-event" : undefined}>
                  {line.speaker !== null ? <b>{line.speaker}</b> : null}
                  {line.text}
                </li>
              ))
            ) : (
              <li>{lastNotice(view)}</li>
            )}
          </ul>
        </section>

        {sheet === "role" ? (
          <PhoneSheet title="내 역할" onClose={closeSheet}>
            <RoleDetails view={view} roomCode={roomCode} />
          </PhoneSheet>
        ) : null}
        {sheet === "log" ? (
          <PhoneSheet title="원탁 기록" onClose={closeSheet}>
            <PhoneLog
              view={view}
              canTalk={canTalk}
              talk={talk}
              setTalk={setTalk}
              onTalk={() => {
                onAct({ type: "talk", actorId: view.viewerId, text: talk });
                setTalk("");
              }}
            />
          </PhoneSheet>
        ) : null}
      </div>

      <PhoneActionBar
        view={view}
        picked={picked}
        setPicked={setPicked}
        snipeMode={snipeMode}
        setSnipeMode={setSnipeMode}
        sheetOpen={sheet !== null}
        closeSheet={closeSheet}
        done={done?.stage === stage ? done.text : null}
        error={error}
        onAct={act}
        onStep={step}
        onShowResult={onShowResult}
      />

      {leaving ? (
        <div className="overlay">
          <section className="modal" role="dialog" aria-modal="true" aria-label="게임 나가기">
            <h2>게임을 그만둘까요?</h2>
            <p className="action-hint">지금 하던 판은 사라집니다.</p>
            <div className="modal-actions">
              <button type="button" className="primary-button" onClick={() => setLeaving(false)}>
                계속하기
              </button>
              <button type="button" className="secondary-button" onClick={onExit}>
                나가기
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 좌석 12칸
// ─────────────────────────────────────────────────────────────────────────────

function PhoneSeats({
  view,
  picked,
  snipeMode,
  onPick,
}: {
  view: ViewModel;
  picked: readonly string[];
  snipeMode: boolean;
  onPick: (id: string) => void;
}) {
  const selectable = selectableIds(view, snipeMode);
  const numbered = pickLimit(view, snipeMode) > 1;

  return (
    <div className="phone-seats" data-choosing={selectable.length > 0}>
      {view.seats.map((seat, index) => {
        const order = picked.indexOf(seat.id);
        const isMe = seat.id === view.viewerId;
        const tag = seatTag(view, seat);
        return (
          <button
            key={seat.id}
            type="button"
            className={`phone-seat avatar-${(index % 13) + 1}`}
            data-dead={!seat.alive}
            data-accused={view.phase === "trial" && view.nomineeId === seat.id}
            disabled={!selectable.includes(seat.id)}
            aria-pressed={order >= 0}
            onClick={() => onPick(seat.id)}
            aria-label={`${seat.seat}번 좌석 ${seat.displayName}${isMe ? "(나)" : ""}, ${
              seat.alive ? `체력 ${seat.hp}` : "사망"
            }${tag ? `, ${tag.text}` : ""}`}
          >
            <span className="phone-seat-hp" aria-hidden="true">
              {seat.alive ? "♥".repeat(Math.max(0, seat.hp)) : ""}
            </span>
            {order >= 0 ? (
              <span className="phone-seat-mark" aria-hidden="true">
                {numbered ? order + 1 : "✓"}
              </span>
            ) : isMe ? (
              <span className="phone-seat-me" aria-hidden="true">
                나
              </span>
            ) : null}
            <span className="phone-seat-face" aria-hidden="true">
              {seat.avatar}
            </span>
            <span className="phone-seat-name">{seat.displayName}</span>
            {tag ? (
              <span className="phone-seat-tag" data-tone={tag.tone}>
                {tag.text}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/** 이름 아래 한 줄. 판단에 더 필요한 것부터 하나만 보여 준다. */
function seatTag(view: ViewModel, seat: SeatView): { text: string; tone: string } | null {
  if (seat.knownRoleId && seat.id !== view.viewerId) {
    const mafia = ROLE_COPY[seat.knownRoleId].factionName === FACTION_NAME.mafia;
    return { text: ROLE_COPY[seat.knownRoleId].name, tone: mafia ? "danger" : "gold" };
  }
  if (view.phase === "trial" && view.nomineeId === seat.id) return { text: "재판 중", tone: "danger" };
  if (!seat.alive) return { text: "사망", tone: "plain" };
  if (seat.duplicated) return { text: "같은 얼굴", tone: "gold" };
  return null;
}

// ─────────────────────────────────────────────────────────────────────────────
// 지금 할 일 — 화면 아래에 늘 붙어 있다
// ─────────────────────────────────────────────────────────────────────────────

function PhoneActionBar({
  view,
  picked,
  setPicked,
  snipeMode,
  setSnipeMode,
  sheetOpen,
  closeSheet,
  done,
  error,
  onAct,
  onStep,
  onShowResult,
}: {
  view: ViewModel;
  picked: readonly string[];
  setPicked: (ids: string[]) => void;
  snipeMode: boolean;
  setSnipeMode: (value: boolean) => void;
  sheetOpen: boolean;
  closeSheet: () => void;
  done: string | null;
  error: string | null;
  onAct: (action: FlowAction) => void;
  onStep: () => void;
  onShowResult: () => void;
}) {
  const me = view.viewerId;
  const mine = view.myRequirements[0] ?? null;
  const pool = mine ? (view.legalTargetIds[mine.kind] ?? []) : [];
  const picksPerson = snipeMode || (mine !== null && TARGETING.includes(mine.kind) && pool.length > 0);
  const limit = pickLimit(view, snipeMode);
  const nameOf = (id: string | undefined) => displayNameIn(view, id ?? null);
  const only = picked.length === 1 ? picked[0] : undefined;

  const task = describeTask(view, { mine, pool, picked, limit, snipeMode, done });

  const stopSniping = () => {
    setPicked([]);
    setSnipeMode(false);
  };

  /** 한 명을 고르는 버튼. 아직 안 골랐으면 버튼이 무엇을 하면 되는지 말해 준다. */
  const personButton = (label: string, onConfirm: (id: string) => void) => (
    <button
      type="button"
      className="primary-button phone-main"
      disabled={only === undefined}
      onClick={() => {
        if (only !== undefined) onConfirm(only);
      }}
    >
      {only === undefined ? "사람을 먼저 누르세요" : `${nameOf(only)} 님을 ${label}`}
    </button>
  );

  const over = isOver(view);

  const main = (): ReactNode => {
    if (over) {
      return (
        <button type="button" className="primary-button phone-main" onClick={onShowResult}>
          결과로 돌아가기
        </button>
      );
    }
    if (sheetOpen && picksPerson && picked.length < limit) {
      return (
        <button type="button" className="primary-button phone-main" onClick={closeSheet}>
          창 닫고 사람 고르기
        </button>
      );
    }
    if (snipeMode) {
      return personButton("쏜다", (targetId) => {
        onAct({ type: "snipe", actorId: me, targetId });
        setSnipeMode(false);
      });
    }
    if (mine?.kind === "listen") {
      return (
        <button
          type="button"
          className="primary-button phone-main"
          onClick={() => onAct({ type: "listen", actorId: me })}
        >
          문에 귀를 대고 듣는다
        </button>
      );
    }
    if (mine?.kind === "disguise") {
      return (
        <div className="phone-pair">
          <button
            type="button"
            className="primary-button phone-main"
            onClick={() => onAct({ type: "disguise", actorId: me, use: true })}
          >
            변신한다
          </button>
          <button
            type="button"
            className="secondary-button phone-main"
            onClick={() => onAct({ type: "disguise", actorId: me, use: false })}
          >
            그대로 있는다
          </button>
        </div>
      );
    }
    if (mine?.kind === "verdict") {
      return (
        <div className="phone-pair">
          <button
            type="button"
            className="primary-button phone-main"
            onClick={() => onAct({ type: "verdict", actorId: me, choice: "kill" })}
          >
            죽인다
          </button>
          <button
            type="button"
            className="secondary-button phone-main"
            onClick={() => onAct({ type: "verdict", actorId: me, choice: "spare" })}
          >
            살린다
          </button>
        </div>
      );
    }
    if (mine && picksPerson) {
      if (mine.kind !== "night-bomb") {
        return personButton(TARGET_TASK[mine.kind]?.verb ?? "고른다", (targetId) => {
          const action = singleTargetAction(mine.kind, me, targetId);
          if (action) onAct(action);
        });
      }
      if (picked.length < limit) {
        return (
          <button type="button" className="primary-button phone-main" disabled>
            {picked.length === 0
              ? `사람 ${limit}명을 누르세요`
              : `${limit - picked.length}명 더 누르세요`}
          </button>
        );
      }
      return (
        <div className="phone-pair">
          {picked.map((id) => (
            <button
              key={id}
              type="button"
              className="primary-button phone-main"
              onClick={() =>
                onAct({ type: "night-bomb", actorId: me, targetId: id, candidates: [...picked] })
              }
            >
              {nameOf(id)}
            </button>
          ))}
        </div>
      );
    }
    if (!view.isHost) return null;
    return (
      <button
        type="button"
        className="primary-button phone-main"
        disabled={!view.canAdvance}
        onClick={onStep}
      >
        {!view.canAdvance ? "짝이 고르는 중입니다" : view.spectating ? "끝까지 보기" : "다음으로"}
      </button>
    );
  };

  const canSkip = !over && !snipeMode && mine !== null && view.isHost && view.canAdvance;
  const canSnipe = !over && !snipeMode && view.snipeTargetIds.length > 0;

  return (
    <footer className="phone-bar">
      {error ? (
        <p className="phone-error" role="alert">
          {error}
        </p>
      ) : null}
      <p className="phone-bar-top">
        <span className="phone-now">지금 할 일</span>
        {view.phase === "night" && view.nightStepPrompt ? (
          <span>
            사회자 “{view.nightStepPrompt}” {view.nightStepIndex + 1}/{view.nightStepCount}
          </span>
        ) : null}
      </p>
      <p className="phone-task" aria-live="polite">
        <strong>{task.title}</strong>
        <span>{task.hint}</span>
      </p>

      {main()}

      {snipeMode || canSkip || canSnipe ? (
        <div className="phone-extra">
          {snipeMode ? (
            <button type="button" className="secondary-button" onClick={stopSniping}>
              안 쏜다
            </button>
          ) : null}
          {canSkip ? (
            <button type="button" className="secondary-button" onClick={onStep}>
              안 하고 넘기기
            </button>
          ) : null}
          {canSnipe ? (
            <button
              type="button"
              className="danger-button"
              onClick={() => {
                closeSheet();
                setPicked([]);
                setSnipeMode(true);
              }}
            >
              저격하기 (총알 {view.snipeShotsLeft}발)
            </button>
          ) : null}
        </div>
      ) : null}
    </footer>
  );
}

/** 지금 무엇을 해야 하는지 한 줄, 그리고 도움말 한 줄. */
function describeTask(
  view: ViewModel,
  now: {
    mine: Requirement | null;
    pool: readonly string[];
    picked: readonly string[];
    limit: number;
    snipeMode: boolean;
    done: string | null;
  },
): { title: string; hint: string } {
  const { mine, pool, picked, limit, snipeMode, done } = now;
  const press = "아래 버튼을 눌러 넘기세요.";

  if (isOver(view)) {
    return { title: "게임이 끝났습니다", hint: "무슨 일이 있었는지 위에서 읽어 보세요." };
  }
  if (snipeMode) {
    return { title: "총으로 쏠 1명을 고르세요", hint: "맞은 사람은 바로 죽습니다. 의사도 못 막습니다." };
  }

  if (mine) {
    if (mine.kind === "listen") {
      return { title: "시민은 밤에 쓸 능력이 없습니다", hint: "문밖 소리를 듣고 넘기세요." };
    }
    if (mine.kind === "disguise") {
      return {
        title: "다른 사람 얼굴로 변신할까요?",
        hint: "오늘 하루 시민 한 명과 똑같아 보입니다.",
      };
    }
    if (mine.kind === "verdict") {
      const ally = view.allies.find((one) => one.id === view.nomineeId);
      return {
        title: `${displayNameIn(view, view.nomineeId)} 님을 죽일까요, 살릴까요?`,
        hint: `${ally ? `같은 편인 ${ROLE_COPY[ally.roleId].name}입니다! ` : ""}절반 이상이 ‘죽인다’를 고르면 죽습니다.`,
      };
    }
    if (pool.length === 0) return { title: "고를 수 있는 사람이 없습니다", hint: press };
    if (mine.kind === "night-bomb") {
      return picked.length < limit
        ? { title: `폭탄 후보 ${limit}명을 고르세요`, hint: "그중 1명은 죽고, 나머지는 다칩니다." }
        : { title: "누구에게 터뜨릴까요?", hint: "고른 1명은 죽고, 나머지는 다칩니다." };
    }
    const target = TARGET_TASK[mine.kind];
    if (target) {
      const selfAllowed = mine.kind !== "protect" || pool.includes(view.viewerId);
      return { title: target.title, hint: selfAllowed ? target.hint : "위에서 사람을 누르세요." };
    }
  }

  if (view.spectating) {
    return { title: "당신은 죽었습니다", hint: "이제 모두의 정체가 보입니다. 끝까지 지켜보세요." };
  }
  if (!view.isHost) {
    return { title: done ?? "지금은 할 일이 없습니다", hint: "방장이 넘길 때까지 기다리세요." };
  }
  if (!view.canAdvance) {
    return { title: done ?? "지금은 할 일이 없습니다", hint: "짝이 고를 때까지 기다리세요." };
  }
  if (done) return { title: done, hint: press };
  if (view.phase === "trial" && view.nomineeId === view.viewerId) {
    return { title: "내가 재판을 받습니다", hint: "나는 투표할 수 없습니다. 결과를 보러 넘기세요." };
  }
  if (view.phase === "dawn") {
    return { title: "지난밤 소식을 읽으세요", hint: `다 읽었으면 ${press}` };
  }
  if (view.phase === "night") {
    return { title: "아직 내 차례가 아닙니다", hint: press };
  }
  return { title: "지금은 할 일이 없습니다", hint: press };
}

/** 방금 낸 행동을 다시 말해 준다 — 눌렀는데 아무 일도 없어 보이면 두 번 누르게 된다. */
function doneText(view: ViewModel, action: FlowAction): string | null {
  const name = "targetId" in action ? displayNameIn(view, action.targetId) : "";
  switch (action.type) {
    case "night-kill":
      return `${name} 님을 죽이기로 했습니다`;
    case "night-bomb":
      return `${name} 님에게 폭탄을 터뜨립니다`;
    case "investigate":
      return `${name} 님을 검사합니다`;
    case "protect":
      return `${name} 님을 지킵니다`;
    case "convert":
      return `${name} 님을 사제로 만듭니다`;
    case "listen":
      return `오늘 밤 사회자는 ${view.nightStepCount}번 부릅니다`;
    case "disguise":
      return action.use ? "변신하기로 했습니다" : "그대로 있기로 했습니다";
    case "nominate":
      return `${name} 님에게 표를 주었습니다`;
    case "verdict":
      return action.choice === "kill" ? "‘죽인다’에 투표했습니다" : "‘살린다’에 투표했습니다";
    default:
      return null;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 소식과 기록
// ─────────────────────────────────────────────────────────────────────────────

function collectNews(view: ViewModel, mark: ReadMark): NewsLine[] {
  return [
    ...view.feed
      .slice(mark.feed)
      .map((entry) => ({ id: entry.id, speaker: null, text: entry.text })),
    ...view.messages
      .slice(mark.messages)
      .filter((message) => message.kind === "speech")
      .map((message) => ({
        id: message.id,
        speaker: displayNameIn(view, message.speakerId) || "기록",
        text: message.text,
      })),
  ];
}

function lastNotice(view: ViewModel): string {
  const notices = view.messages.filter((message) => message.kind === "system");
  return notices[notices.length - 1]?.text ?? "아직 아무 일도 없습니다.";
}

function PhoneSheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <section className="phone-sheet" role="dialog" aria-label={title}>
      <header className="phone-sheet-head">
        <strong>{title}</strong>
        <button type="button" className="secondary-button" onClick={onClose}>
          닫기 ✕
        </button>
      </header>
      {children}
    </section>
  );
}

function RoleDetails({ view, roomCode }: { view: ViewModel; roomCode: string | null }) {
  const role = ROLE_COPY[view.self.roleId];
  return (
    <div className="phone-sheet-body phone-role-details">
      <p className="phone-role-name">
        <strong>{role.name}</strong>
        <span data-faction={view.self.faction}>{FACTION_NAME[view.self.faction]}</span>
      </p>
      <p>{role.ability}</p>
      <p>
        {view.self.alive ? `체력 ${view.self.hp}` : "사망"}
        {view.self.convertedAtDay !== null
          ? " · 사제가 되었습니다. 이제 교주 진영이 이겨야 나도 이깁니다."
          : ""}
      </p>
      <h3>같은 편</h3>
      {view.allies.length === 0 ? (
        <p>아직 아는 같은 편이 없습니다. 누구도 쉽게 믿지 마세요.</p>
      ) : (
        <ul>
          {view.allies.map((ally) => (
            <li key={ally.id}>
              <b>{ally.name}</b> {ROLE_COPY[ally.roleId].name}
            </li>
          ))}
        </ul>
      )}
      {view.mode === "duo" ? (
        <p>
          온라인 듀오 · {view.isHost ? "방장" : "참가자"}
          {roomCode ? ` · 방 코드 ${roomCode}` : ""}
        </p>
      ) : null}
    </div>
  );
}

function PhoneLog({
  view,
  canTalk,
  talk,
  setTalk,
  onTalk,
}: {
  view: ViewModel;
  canTalk: boolean;
  talk: string;
  setTalk: (value: string) => void;
  onTalk: () => void;
}) {
  const [tab, setTab] = useState<"talk" | "events">("talk");
  const lines =
    tab === "talk"
      ? view.messages.map((message) => ({
          id: message.id,
          head: message.speakerId ? displayNameIn(view, message.speakerId) : "사회자",
          text: message.text,
        }))
      : view.feed.map((entry) => ({ id: entry.id, head: `${entry.day}일차`, text: entry.text }));

  return (
    <>
      <div className="phone-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "talk"} onClick={() => setTab("talk")}>
          대화
        </button>
        <button type="button" role="tab" aria-selected={tab === "events"} onClick={() => setTab("events")}>
          사건
        </button>
      </div>
      {tab === "talk" && canTalk ? (
        <form
          className="phone-talk"
          onSubmit={(event) => {
            event.preventDefault();
            if (talk.trim().length > 0) onTalk();
          }}
        >
          {/* 입력칸이 위에 있어야 화면 자판에 가리지 않는다 */}
          <input
            className="text-input"
            value={talk}
            maxLength={280}
            aria-label="원탁에 할 말"
            placeholder="하고 싶은 말을 쓰세요"
            enterKeyHint="send"
            onChange={(event) => setTalk(event.target.value)}
          />
          <button type="submit" className="primary-button" disabled={talk.trim().length === 0}>
            말하기
          </button>
        </form>
      ) : null}
      <ul className="phone-sheet-body phone-log">
        {lines.length === 0 ? <li>아직 아무 일도 없습니다.</li> : null}
        {[...lines].reverse().map((line) => (
          <li key={line.id}>
            <b>{line.head}</b>
            <span>{line.text}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
