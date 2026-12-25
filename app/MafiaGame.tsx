"use client";

/**
 * 게임 화면. **규칙을 판정하지 않고, 상태도 직접 읽지 않는다.**
 *
 * 판정은 `lib/rules`, 진행은 `lib/flow`, 그리고 화면이 보는 것은 뷰모델 하나다
 * (`lib/flow/viewModel`). 뷰모델을 만드는 쪽만 둘이다.
 *
 *   - 솔로·호스트: 자기 `Session` 에서 만든다
 *   - 온라인 게스트: 호스트가 보내 준 것을 그대로 받는다 (`Session` 이 없다)
 *
 * 그래서 이 파일에 "솔로냐 게스트냐" 분기가 거의 없다. 게스트가 누를 수 없는 것(진행)은
 * 뷰모델의 `canAdvance` 가 이미 false 로 알려 준다.
 */

import { useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";

import { getRules } from "@/lib/rules/browserRules";
import type { Faction } from "@/lib/rules/types";
import { aiFiller, aiInterlude } from "@/lib/ai/brain";
import { advanceUntilInput, createSession, submit } from "@/lib/flow/session";
import type { FlowAction, Requirement, Session } from "@/lib/flow/types";
import { displayNameIn, toViewModel, type SeatView, type ViewModel } from "@/lib/flow/viewModel";
import { normalizeRoomCode } from "@/lib/online/protocol";
import { hostDuoRoom, joinDuoRoom, type DuoController, type DuoSnapshot } from "./duoSession";
import {
  FACTION_NAME,
  PHASE_COPY,
  pickLimit,
  REQUIREMENT_COPY,
  ROLE_COPY,
  selectableIds,
  singleTargetAction,
  TARGETING,
  type RoleCopy,
} from "./gameCopy";
import { Landing, type LandingDialog, type OnlineStatus } from "./Landing";
import { PhoneTable, usePhoneLayout } from "./PhoneTable";

// ─────────────────────────────────────────────────────────────────────────────
// 화면
// ─────────────────────────────────────────────────────────────────────────────

export default function MafiaGame() {
  const rules = useMemo(() => getRules(), []);

  // 솔로는 이 세션을 직접 갖는다. 온라인은 duo 컨트롤러가 대신 들고 있다.
  const [session, setSession] = useState<Session | null>(null);
  const [duo, setDuo] = useState<DuoController | null>(null);
  const [duoSnap, setDuoSnap] = useState<DuoSnapshot | null>(null);

  const [dialog, setDialog] = useState<LandingDialog>(null);
  const [playerName, setPlayerName] = useState("");
  const [roomCodeInput, setRoomCodeInput] = useState("");
  const [revealed, setRevealed] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [talk, setTalk] = useState("");
  const [tab, setTab] = useState<"talk" | "events">("talk");
  const [error, setError] = useState<string | null>(null);
  const [snipeMode, setSnipeMode] = useState(false);
  const isPhone = usePhoneLayout();
  /** 휴대폰에서 결과 창을 닫고 끝난 판을 둘러보는 중인가 */
  const [reviewing, setReviewing] = useState(false);

  /**
   * 초대 링크로 들어왔으면 참가 화면을 코드가 채워진 채로 연다.
   *
   * `?room=ABC123` — 방장이 "초대 링크 복사" 로 만든 주소다. 코드를 불러 주고 받아 적는
   * 단계가 사라진다. 이름만 넣고 누르면 바로 원탁에 앉는다.
   */
  useEffect(() => {
    if (typeof window === "undefined") return;
    const raw = new URLSearchParams(window.location.search).get("room");
    if (!raw) return;
    const code = normalizeRoomCode(raw);
    if (code === null) return;
    // 초기 state 로 옮기면 규칙은 만족하지만 하이드레이션이 깨진다 — 이 화면은
    // scripts/build-pages.mjs 가 정적 index.html 로 굳혀 모든 주소에 같은 HTML 을 내려주므로,
    // 첫 렌더에서 location 을 읽으면 서버가 만든 HTML 과 달라진다. 이펙트가 맞는 자리다.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRoomCodeInput(code);
    setDialog("join");
    // 주소창은 정리한다 — 새로고침 때마다 다시 열리면 성가시다
    window.history.replaceState(null, "", window.location.pathname);
  }, []);

  // duo 컨트롤러의 변화를 화면으로 끌어온다
  useEffect(() => {
    if (!duo) return;
    // 제대로 된 처방은 useSyncExternalStore 다. 그러려면 duo.snapshot() 이 호출마다 새 객체를
    // 만들지 않고 notify 까지 같은 객체를 돌려줘야 하는데(안 그러면 무한 렌더), 그건
    // duoSession 의 호스트·게스트 양쪽과 setDuoSnap 5군데를 함께 고치는 일이다.
    // 온라인 듀오 경로를 실제로 돌려보지 않고 손대지 않는다 — 지금 동작은 정상이다.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDuoSnap(duo.snapshot());
    return duo.subscribe(() => setDuoSnap(duo.snapshot()));
  }, [duo]);

  const view: ViewModel | null = useMemo(() => {
    if (duo) return duoSnap?.view ?? null;
    if (!session) return null;
    const meId = session.humanIds[0];
    if (!meId) return null;
    return toViewModel(session, rules, meId, { isHost: true, revision: 0 });
  }, [duo, duoSnap, session, rules]);

  const resetLocal = useCallback(() => {
    setRevealed(false);
    setPicked([]);
    setTalk("");
    setSnipeMode(false);
    setReviewing(false);
    setError(null);
  }, []);

  const startSolo = useCallback(
    (name: string) => {
      setDuo(null);
      setDuoSnap(null);
      setSession(createSession({ mode: "solo", hostName: name }, rules));
      resetLocal();
      setDialog(null);
    },
    [rules, resetLocal],
  );

  const exitGame = useCallback(() => {
    duo?.close();
    setDuo(null);
    setDuoSnap(null);
    setSession(null);
    resetLocal();
  }, [duo, resetLocal]);

  /** 행동을 낸다. 솔로면 바로 규칙에 통과시키고, 온라인이면 호스트에게 올린다. */
  const act = useCallback(
    (action: FlowAction) => {
      if (duo) {
        duo.submit(action);
        setPicked([]);
        return;
      }
      if (!session) return;
      const result = submit(session, rules, action);
      if (!result.ok) {
        setError(result.reason);
        return;
      }
      setError(null);
      setPicked([]);
      setSession(result.session);
    },
    [duo, session, rules],
  );

  /** 진행. 호스트만 누를 수 있다 — 게스트는 버튼 자체가 없다. */
  const step = useCallback(() => {
    if (duo) {
      duo.advance();
      setPicked([]);
      setTalk("");
      return;
    }
    if (!session) return;
    const withAi = aiInterlude(session, rules);
    // 내 차례가 아닌 사회자 호출은 자동으로 지나간다 — 빈 클릭을 만들지 않는다.
    const result = advanceUntilInput(withAi, rules, aiFiller);
    if (!result.ok) {
      setError("아직 당신이 낼 행동이 남아 있습니다.");
      setSession(withAi);
      return;
    }
    setError(null);
    setPicked([]);
    setTalk("");
    setSession(aiInterlude(result.session, rules));
  }, [duo, session, rules]);

  // ── 온라인 방 ──────────────────────────────────────────────────────────────

  const createRoom = useCallback(async () => {
    setError(null);
    try {
      const controller = await hostDuoRoom({ rules, hostName: playerName.trim() || "방장" });
      setSession(null);
      setDuo(controller);
      resetLocal();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "방을 만들지 못했습니다.");
    }
  }, [rules, playerName, resetLocal]);

  const joinRoom = useCallback(async () => {
    setError(null);
    const code = normalizeRoomCode(roomCodeInput);
    if (code === null) {
      setError("방 코드는 6자리입니다. 다시 확인해 주세요.");
      return;
    }
    try {
      const controller = await joinDuoRoom({
        roomCode: code,
        guestName: playerName.trim() || "친구",
      });
      setSession(null);
      setDuo(controller);
      resetLocal();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "방에 참가하지 못했습니다.");
    }
  }, [roomCodeInput, playerName, resetLocal]);

  const duoStatus: OnlineStatus = mapStatus(duoSnap?.status ?? "idle");
  const duoError = duoSnap?.error ?? null;

  // 게임이 아직 없으면 표지·대기실
  if (!view) {
    return (
      <Landing
        dialog={dialog}
        setDialog={setDialog}
        playerName={playerName}
        setPlayerName={setPlayerName}
        roomCodeInput={roomCodeInput}
        setRoomCodeInput={setRoomCodeInput}
        startLocalGame={startSolo}
        createRoom={createRoom}
        joinRoom={joinRoom}
        onlineSession={duoSnap ? { roomCode: duoSnap.roomCode, role: duoSnap.role } : null}
        onlineStatus={duoStatus}
        guestConnected={duoSnap?.partnerConnected ?? false}
        onlineName={duoSnap?.partnerName ?? ""}
        startOnlineGame={() => duo?.startGame()}
        error={error ?? duoError}
        clearError={() => setError(null)}
        resetOnline={() => {
          duo?.close();
          setDuo(null);
          setDuoSnap(null);
        }}
      />
    );
  }

  const roleCopy = ROLE_COPY[view.self.roleId];
  const phaseCopy = PHASE_COPY[view.phase] ?? PHASE_COPY["ended"]!;

  if (!revealed) {
    return <RoleReveal roleCopy={roleCopy} onConfirm={() => setRevealed(true)} />;
  }

  const shownError = error ?? duoError;

  /**
   * 좌석을 눌렀다. 이미 고른 사람이면 빼고, 정해진 수를 넘으면 **먼저 고른 사람부터** 뺀다.
   * 예전에는 다른 사람을 누르면 둘 다 골라져서 제출 버튼이 잠겼다.
   */
  const pickSeat = (id: string) =>
    setPicked((current) =>
      current.includes(id)
        ? current.filter((x) => x !== id)
        : [...current, id].slice(-pickLimit(view, snipeMode)),
    );

  const resultDialog =
    view.winner !== null || view.phase === "ended" ? (
      <WinnerDialog
        winner={view.winner}
        myFaction={view.self.faction}
        canRestart={view.mode === "solo"}
        onRestart={() => startSolo(playerName || "방장")}
        onExit={exitGame}
        onReview={isPhone ? () => setReviewing(true) : null}
        diedEarly={isPhone && !view.self.alive}
      />
    ) : null;

  if (isPhone) {
    return (
      <div className="app-shell">
        <PhoneTable
          view={view}
          picked={picked}
          onPick={pickSeat}
          setPicked={setPicked}
          talk={talk}
          setTalk={setTalk}
          snipeMode={snipeMode}
          setSnipeMode={setSnipeMode}
          onAct={act}
          onStep={step}
          onShowResult={() => setReviewing(false)}
          onExit={exitGame}
          error={shownError}
          roomCode={duoSnap?.roomCode ?? null}
        />
        {reviewing ? null : resultDialog}
      </div>
    );
  }

  return (
    <div className="app-shell">
      <div className="game">
        <header className="game-header">
          <div className="phase-lockup">
            <span className="phase-icon">{phaseCopy.icon}</span>
            <div>
              <p className="eyebrow">
                {view.day}일차 · {phaseCopy.title}
              </p>
              <strong>{phaseCopy.kicker}</strong>
            </div>
          </div>
          <div className="header-note">
            {view.mode === "duo" ? (
              <span className="muted">
                온라인 듀오 · {view.isHost ? "방장" : "참가자"}
                {duoSnap?.roomCode ? ` · ${duoSnap.roomCode}` : ""}
              </span>
            ) : null}
            <button type="button" className="quiet-button" onClick={exitGame}>
              게임 나가기
            </button>
          </div>
        </header>

        {shownError ? (
          <p className="error-banner" role="alert">
            {shownError}
          </p>
        ) : null}

        <div className="game-grid">
          <div className="side-stack">
            <section className="panel role-card">
              <header className="panel-header">
                <span className="eyebrow">비밀 역할</span>
                <span className="muted">나만 볼 수 있음</span>
              </header>
              <p className="role-symbol">{roleCopy.symbol}</p>
              <strong>{roleCopy.name}</strong>
              <p className="faction-label">{FACTION_NAME[view.self.faction]}</p>
              <p>{roleCopy.ability}</p>
              <p className="muted">
                체력 {view.self.hp} · {view.self.alive ? "생존" : "사망"}
                {view.self.convertedAtDay !== null ? " · 사제(전향)" : ""}
              </p>
            </section>

            <section className="panel partner-card">
              <header className="panel-header">
                <span className="eyebrow">같은 편 정보</span>
              </header>
              {view.allies.length === 0 ? (
                <p className="muted">확인된 동료가 없습니다. 누구도 쉽게 믿지 마세요.</p>
              ) : (
                <ul className="log-list">
                  {view.allies.map((ally) => (
                    <li key={ally.id} className="log-entry">
                      <span className="log-speaker">{ally.name}</span>
                      <span>{ROLE_COPY[ally.roleId].name}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <section className="panel board-panel">
            <header className="panel-header">
              <span className="eyebrow">{phaseCopy.title}</span>
              <span className="muted">{phaseCopy.description}</span>
            </header>

            <SeatRing
              seats={view.seats}
              picked={picked}
              selectableIds={selectableIds(view, snipeMode)}
              onPick={pickSeat}
            />

            <ActionPanel
              view={view}
              picked={picked}
              setPicked={setPicked}
              talk={talk}
              setTalk={setTalk}
              snipeMode={snipeMode}
              setSnipeMode={setSnipeMode}
              onAct={act}
              onStep={step}
            />
          </section>

          <section className="panel">
            <header className="panel-header">
              <span className="eyebrow">원탁 기록</span>
              <span className="muted">내가 아는 것만</span>
            </header>
            <div className="log-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                className="log-tab"
                aria-selected={tab === "talk"}
                onClick={() => setTab("talk")}
              >
                대화
              </button>
              <button
                type="button"
                role="tab"
                className="log-tab"
                aria-selected={tab === "events"}
                onClick={() => setTab("events")}
              >
                사건
              </button>
            </div>
            <ul className="log-list">
              {tab === "talk"
                ? [...view.messages].reverse().map((message) => (
                    <li key={message.id} className="log-entry">
                      <span className="log-speaker">
                        {message.speakerId ? displayNameIn(view, message.speakerId) : "기록"}
                      </span>
                      <span>{message.text}</span>
                    </li>
                  ))
                : [...view.feed].reverse().map((entry) => (
                    <li key={entry.id} className="log-entry">
                      <span className="log-speaker">{entry.day}일차</span>
                      <span>{entry.text}</span>
                    </li>
                  ))}
              {tab === "events" && view.feed.length === 0 ? (
                <li className="empty-state">아직 공개된 사건이 없습니다.</li>
              ) : null}
            </ul>
          </section>
        </div>
      </div>

      {resultDialog}
    </div>
  );
}

/** 전송 계층의 상태 이름을 랜딩이 쓰는 말로 옮긴다. */
function mapStatus(status: DuoSnapshot["status"]): OnlineStatus {
  switch (status) {
    case "opening":
      return "opening";
    case "waiting":
      return "waiting";
    case "connected":
      return "connected";
    case "reconnecting":
      return "reconnecting";
    case "guest-replaced":
    case "host-disconnected":
    case "closed":
      return "closed";
    default:
      return "idle";
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 원탁
// ─────────────────────────────────────────────────────────────────────────────

function SeatRing({
  seats,
  picked,
  onPick,
  selectableIds: selectable,
}: {
  seats: readonly SeatView[];
  picked: readonly string[];
  onPick: (id: string) => void;
  selectableIds: readonly string[];
}) {
  return (
    <div className="round-table is-ring">
      <div className="table-center">
        <span className="eyebrow">원탁</span>
        <strong>{seats.filter((s) => s.alive).length}명 생존</strong>
      </div>
      {seats.map((seat, index) => {
        // 좌석을 원형으로 배치한다 — 인원이 바뀌어도 좌표를 손보지 않는다.
        // 좁은 화면(≤880px)에서는 CSS 가 이 값을 쓰지 않고 3열 그리드로 접힌다.
        const angle = (index / seats.length) * Math.PI * 2 - Math.PI / 2;
        const top = 50 + Math.sin(angle) * 40;
        const left = 50 + Math.cos(angle) * 42;
        const canPick = selectable.includes(seat.id);
        return (
          <button
            key={seat.id}
            type="button"
            className={`player-card avatar-${(index % 13) + 1}`}
            style={{ "--seat-top": `${top}%`, "--seat-left": `${left}%` } as CSSProperties}
            disabled={!canPick}
            aria-pressed={picked.includes(seat.id)}
            onClick={() => onPick(seat.id)}
            aria-label={`${seat.seat}번 좌석 ${seat.displayName}, ${seat.alive ? `체력 ${seat.hp}` : "사망"}`}
          >
            <span className="avatar" aria-hidden="true">
              {seat.avatar}
            </span>
            <span className="player-meta">
              <span className="player-seat">SEAT {seat.seat}</span>
              <span className="player-name">{seat.displayName}</span>
              <span className="health" aria-hidden="true">
                {seat.alive ? "♥".repeat(Math.max(0, seat.hp)) : "✕"}
              </span>
              {seat.duplicated ? <span className="muted">같은 얼굴 둘</span> : null}
              {seat.knownRoleId ? <span className="muted">{ROLE_COPY[seat.knownRoleId].name}</span> : null}
            </span>
          </button>
        );
      })}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 행동 패널 — 요구 목록이 그대로 화면이 된다
// ─────────────────────────────────────────────────────────────────────────────

function ActionPanel({
  view,
  picked,
  setPicked,
  talk,
  setTalk,
  snipeMode,
  setSnipeMode,
  onAct,
  onStep,
}: {
  view: ViewModel;
  picked: readonly string[];
  setPicked: (ids: string[]) => void;
  talk: string;
  setTalk: (value: string) => void;
  snipeMode: boolean;
  setSnipeMode: (value: boolean) => void;
  onAct: (action: FlowAction) => void;
  onStep: () => void;
}) {
  const me = view.viewerId;
  const mine = view.myRequirements[0] ?? null;
  const waitingForHost = !view.isHost && view.myRequirements.length === 0;

  return (
    <div className="action-panel">
      {view.phase === "night" && view.nightStepPrompt ? (
        <div className="night-call">
          <strong>“{view.nightStepPrompt}”</strong>
          <span className="night-call-meta">
            사회자 호출 {view.nightStepIndex + 1} / {view.nightStepCount}
          </span>
        </div>
      ) : null}

      <div className="action-body">
        {mine ? (
          <>
            <span className="eyebrow">{REQUIREMENT_COPY[mine.kind].title}</span>
            <p className="action-hint">{REQUIREMENT_COPY[mine.kind].hint}</p>
          </>
        ) : (
          <>
            <span className="eyebrow">
              {view.spectating ? "관전" : view.phase === "night" ? "다른 직업의 차례" : "진행"}
            </span>
            <p className="action-hint">
              {view.spectating
                ? "당신은 사망했습니다. 이제 모든 좌석의 정체가 보입니다 — 남은 판을 지켜보세요."
                : waitingForHost
                  ? "낼 행동이 없습니다. 방장이 다음 단계로 넘길 때까지 기다리세요."
                  : view.phase === "night"
                    ? "당신은 이 호출의 대상이 아닙니다. 다음 호출로 넘기세요."
                    : "낼 행동이 없습니다. 다음 단계로 넘기세요."}
            </p>
          </>
        )}

        {mine?.kind === "listen" ? (
          <button
            type="button"
            className="primary-button"
            onClick={() => onAct({ type: "listen", actorId: me })}
          >
            문에 귀를 기울인다 — 오늘 밤 호출 {view.nightStepCount}개
          </button>
        ) : null}

        {mine?.kind === "disguise" ? (
          <div className="action-buttons">
            <button
              type="button"
              className="primary-button"
              onClick={() => onAct({ type: "disguise", actorId: me, use: true })}
            >
              변신한다
            </button>
            <button
              type="button"
              className="secondary-button"
              onClick={() => onAct({ type: "disguise", actorId: me, use: false })}
            >
              오늘은 그대로 있는다
            </button>
          </div>
        ) : null}

        {mine?.kind === "verdict" && view.nomineeId ? (
          <div className="action-buttons">
            <p className="action-hint">
              피고 — <strong>{displayNameIn(view, view.nomineeId)}</strong>
            </p>
            <button
              type="button"
              className="danger-button"
              onClick={() => onAct({ type: "verdict", actorId: me, choice: "kill" })}
            >
              죽인다
            </button>
            <button
              type="button"
              className="secondary-button"
              onClick={() => onAct({ type: "verdict", actorId: me, choice: "spare" })}
            >
              살린다
            </button>
          </div>
        ) : null}

        {mine && TARGETING.includes(mine.kind) ? (
          <TargetSubmit
            view={view}
            requirement={mine}
            picked={picked}
            setPicked={setPicked}
            onAct={onAct}
          />
        ) : null}

        {view.phase === "day" ? (
          <>
            <div className="action-divider" />
            <label className="field">
              <span className="eyebrow">원탁에 남길 발언</span>
              <textarea
                className="talk-input"
                value={talk}
                maxLength={280}
                onChange={(event) => setTalk(event.target.value)}
                placeholder="의심하는 이유를 말하세요."
              />
            </label>
            <button
              type="button"
              className="secondary-button"
              disabled={talk.trim().length === 0}
              onClick={() => onAct({ type: "talk", actorId: me, text: talk })}
            >
              발언하기
            </button>
          </>
        ) : null}

        <div className="action-divider" />

        {view.blockingKinds.length > 0 ? (
          <ul className="blocked-list">
            {[...new Set(view.blockingKinds)].map((kind) => (
              <li key={kind}>아직 남은 제출 — {REQUIREMENT_COPY[kind].title}</li>
            ))}
          </ul>
        ) : null}

        {view.isHost ? (
          <button
            type="button"
            className="primary-button"
            disabled={!view.canAdvance}
            onClick={onStep}
          >
            {view.spectating
              ? "끝까지 보기"
              : view.phase === "night" && view.nightStepIndex + 1 < view.nightStepCount
                ? "다음 호출로"
                : "다음 단계로"}
          </button>
        ) : (
          <p className="action-hint muted">진행은 방장이 넘깁니다.</p>
        )}
      </div>

      {view.snipeTargetIds.length > 0 ? (
        <div className="snipe-float">
          {snipeMode ? (
            <div className="action-buttons">
              <button
                type="button"
                className="danger-button"
                disabled={picked.length !== 1 || !view.snipeTargetIds.includes(picked[0] as string)}
                onClick={() => {
                  const target = picked[0];
                  if (!target) return;
                  onAct({ type: "snipe", actorId: me, targetId: target });
                  setSnipeMode(false);
                }}
              >
                쏜다
              </button>
              <button type="button" className="quiet-button" onClick={() => setSnipeMode(false)}>
                내린다
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="danger-button"
              onClick={() => {
                setPicked([]);
                setSnipeMode(true);
              }}
            >
              저격 (남은 탄 {view.snipeShotsLeft})
            </button>
          )}
        </div>
      ) : null}
    </div>
  );
}

/** 대상을 고르는 제출. 폭탄만 여러 명(후보)을 받는다. */
function TargetSubmit({
  view,
  requirement,
  picked,
  setPicked,
  onAct,
}: {
  view: ViewModel;
  requirement: Requirement;
  picked: readonly string[];
  setPicked: (ids: string[]) => void;
  onAct: (action: FlowAction) => void;
}) {
  const me = view.viewerId;
  const pool = view.legalTargetIds[requirement.kind] ?? [];
  const isBomb = requirement.kind === "night-bomb";
  const needed = pickLimit(view, false);

  if (pool.length === 0) {
    return <p className="action-hint">고를 수 있는 대상이 없습니다. 그대로 넘기세요.</p>;
  }

  return (
    <>
      <div className="selected-target">
        <span className="eyebrow">{isBomb ? `후보 ${picked.length} / ${needed}` : "선택"}</span>
        <span>
          {picked.length === 0
            ? "선택하지 않음"
            : picked.map((id) => displayNameIn(view, id)).join(" · ")}
        </span>
      </div>

      {isBomb && picked.length === needed ? (
        <>
          <p className="action-hint">후보 중 터뜨릴 한 명을 찍으세요.</p>
          <ul className="candidate-chips">
            {picked.map((id) => (
              <li key={id}>
                <button
                  type="button"
                  className="quiet-button"
                  onClick={() =>
                    onAct({ type: "night-bomb", actorId: me, targetId: id, candidates: [...picked] })
                  }
                >
                  {displayNameIn(view, id)} 찍기
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {!isBomb ? (
        <button
          type="button"
          className="primary-button"
          disabled={picked.length !== 1}
          onClick={() => {
            const target = picked[0];
            if (!target) return;
            const action = singleTargetAction(requirement.kind, me, target);
            if (action) onAct(action);
          }}
        >
          {REQUIREMENT_COPY[requirement.kind].verb}
        </button>
      ) : null}

      {picked.length > 0 ? (
        <button type="button" className="quiet-button" onClick={() => setPicked([])}>
          선택 해제
        </button>
      ) : null}
    </>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 모달
// ─────────────────────────────────────────────────────────────────────────────

function RoleReveal({ roleCopy, onConfirm }: { roleCopy: RoleCopy; onConfirm: () => void }) {
  return (
    <div className="overlay">
      <section className="modal role-reveal" role="dialog" aria-modal="true">
        <header className="modal-header">
          <span className="eyebrow">EYES ONLY · 비밀 유지</span>
        </header>
        <p className="role-reveal-seal">{roleCopy.symbol}</p>
        <p className="faction-label">{roleCopy.factionName}</p>
        <strong>{roleCopy.name}</strong>
        <p className="role-teaser">{roleCopy.description}</p>
        <p>{roleCopy.ability}</p>
        <div className="modal-actions">
          <button type="button" className="primary-button" onClick={onConfirm}>
            확인했습니다 · 게임 입장
          </button>
        </div>
      </section>
    </div>
  );
}

function WinnerDialog({
  winner,
  myFaction,
  canRestart,
  onRestart,
  onExit,
  onReview,
  diedEarly,
}: {
  winner: Faction | null;
  myFaction: Faction;
  canRestart: boolean;
  onRestart: () => void;
  onExit: () => void;
  /** 결과 창을 잠깐 닫고 판을 둘러본다. null 이면 그 버튼이 없다 */
  onReview: (() => void) | null;
  /** 사람이 먼저 죽어 나머지가 한꺼번에 지나갔다 — 왜 갑자기 끝났는지 말해 준다 */
  diedEarly: boolean;
}) {
  return (
    <div className="overlay">
      <section className="modal win-modal" role="dialog" aria-modal="true">
        <header className="modal-header">
          <span className="eyebrow">최종 결과</span>
        </header>
        <p className="winner-word">{winner === null ? "무승부" : FACTION_NAME[winner]}</p>
        <p>
          {winner === null
            ? "생존자가 남지 않았습니다."
            : winner === myFaction
              ? "당신의 진영이 승리했습니다."
              : "당신의 진영은 패배했습니다."}
        </p>
        {diedEarly ? (
          <p className="action-hint">당신이 먼저 죽어서 나머지는 빠르게 지나갔습니다.</p>
        ) : null}
        <div className="modal-actions">
          {canRestart ? (
            <button type="button" className="primary-button" onClick={onRestart}>
              다시 하기
            </button>
          ) : null}
          {onReview ? (
            <button type="button" className="secondary-button" onClick={onReview}>
              무슨 일이 있었는지 보기
            </button>
          ) : null}
          <button type="button" className="quiet-button" onClick={onExit}>
            표지로
          </button>
        </div>
      </section>
    </div>
  );
}
