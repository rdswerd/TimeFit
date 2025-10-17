import React, { useEffect, useState, useRef } from "react";

/** ===== 기본 설정 & 유틸 ===== */
const LOCAL_KEY = "timefit_state_pro";
const uuid = () => Math.random().toString(36).slice(2, 10);
const pad = (n) => String(n).padStart(2, "0");
const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const daysUntil = (iso) => {
  if (!iso) return null;
  const t = new Date();
  const e = new Date(iso);
  const diff = Math.ceil(
    (e.setHours(0, 0, 0, 0) - t.setHours(0, 0, 0, 0)) / (1000 * 60 * 60 * 24)
  );
  return diff; // 음수면 지남
};

/** ===== 테마(간단) ===== */
const theme = {
  bg: "#f3f4f6",
  text: "#1f2937",
  sub: "#6b7280",
  card: "#ffffff",
  border: "#e5e7eb",
  primary: "#6a5acd",
  accent: "#10b981",
  warn: "#ef4444",
  chip: "#eef2ff",
  pieStroke: "#111827",
};

/** ===== 색상 팔레트 ===== */
const COLORS = [
  "#ff6384",
  "#36a2eb",
  "#ffcd56",
  "#4bc0c0",
  "#9966ff",
  "#ff9f40",
  "#8bc34a",
];

/** ===== 카드 공통 ===== */
const Card = ({ title, children, style }) => (
  <div
    style={{
      background: theme.card,
      color: theme.text,
      borderRadius: 12,
      padding: 20,
      boxShadow: "0 6px 16px rgba(0,0,0,0.08)",
      border: `1px solid ${theme.border}`,
      flex: 1,
      margin: 10,
      minWidth: 280,
      ...style,
    }}
  >
    {title && <h2 style={{ margin: 0, marginBottom: 12, fontSize: 18 }}>{title}</h2>}
    {children}
  </div>
);

/** ===== 가중치 분배 =====
 * weight = 0.4*difficulty + 0.35*urgency + 0.25*(6-confidence)
 * urgency: D-30 이내일수록 0→1 스케일, 미지정이면 0.3
 */
function computeAllocation(subjects, totalMinutes) {
  if (!subjects.length || totalMinutes <= 0) return [];
  const weights = subjects.map((s) => {
    const d = Math.max(1, Math.min(5, Number(s.difficulty) || 3)) / 5;
    const confPenalty =
      (6 - Math.max(1, Math.min(5, Number(s.confidence) || 3))) / 5;
    const du = daysUntil(s.examDate);
    const urgency = du === null ? 0.3 : Math.max(0, Math.min(1, (30 - du) / 30));
    const w = 0.4 * d + 0.35 * urgency + 0.25 * confPenalty;
    return { id: s.id, name: s.name, weight: Math.max(0.05, w) };
  });
  const sum = weights.reduce((a, b) => a + b.weight, 0);
  // 정수 분 분배 + 총합 보정
  let alloc = weights.map((w) => ({
    id: w.id,
    name: w.name,
    minutes: Math.max(1, Math.floor(totalMinutes * (w.weight / sum))),
  }));
  let diff = totalMinutes - alloc.reduce((a, b) => a + b.minutes, 0);
  let i = 0;
  while (diff !== 0 && alloc.length) {
    if (diff > 0) {
      alloc[i % alloc.length].minutes += 1;
      diff--;
    } else if (diff < 0 && alloc[i % alloc.length].minutes > 1) {
      alloc[i % alloc.length].minutes -= 1;
      diff++;
    }
    i++;
  }
  // 큰 과목부터 정렬(타임라인/타이머 순서)
  alloc.sort((a, b) => b.minutes - a.minutes);
  return alloc;
}

/** ===== 동기부여 멘트 ===== */
function motivationalLine({ progress, mostUrgentName, streakDays, behindPercent }) {
  if (progress >= 1) return "🏆 오늘 목표 완주! 스트레칭하고 가볍게 복기하자.";
  if (behindPercent >= 30) return "🚀 10분만 몰입하면 흐름 되살릴 수 있어!";
  if (mostUrgentName) {
    if (progress < 0.3) return `⏱️ ${mostUrgentName} D-임박! 20분만 먼저 잡고 가자.`;
    if (progress < 0.6) return `🔥 좋아! 다음은 ${mostUrgentName}로 페이스 유지!`;
  }
  if (streakDays >= 3) return `💪 연속 ${streakDays}일 80% 달성! 오늘도 갱신 가자.`;
  if (progress < 0.3) return "🌱 첫 20분이 전부야. 스타트가 절반!";
  if (progress < 0.6) return "⚡ 리듬 좋다! 물 한 모금 후 바로 이어가기.";
  return "🎯 라스트 스퍼트! 지금 페이스 그대로면 100%다.";
}

/** ===== App ===== */
export default function App() {
  // 과목
  const [subjects, setSubjects] = useState([
    { id: uuid(), name: "국어", difficulty: 3, confidence: 3, examDate: "" },
    { id: uuid(), name: "수학", difficulty: 4, confidence: 2, examDate: "" },
    { id: uuid(), name: "영어", difficulty: 3, confidence: 3, examDate: "" },
  ]);

  // 설정 & 상태
  const [totalMinutes, setTotalMinutes] = useState(180);
  const [allocation, setAllocation] = useState([]); // [{id,name,minutes}]
  const [currentIdx, setCurrentIdx] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [running, setRunning] = useState(false);
  const timerRef = useRef(null);

  // 히스토리(주간 보드): { [YYYY-MM-DD]: { planned: number, actual: number } }
  const [history, setHistory] = useState({});
  const today = todayKey();

  // 로드
  useEffect(() => {
    const raw = localStorage.getItem(LOCAL_KEY);
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed.subjects) setSubjects(parsed.subjects);
        if (parsed.totalMinutes) setTotalMinutes(parsed.totalMinutes);
        if (parsed.allocation) setAllocation(parsed.allocation);
        if (parsed.history) setHistory(parsed.history);
        if (parsed.currentIdx != null) setCurrentIdx(parsed.currentIdx);
        if (parsed.secondsLeft != null) setSecondsLeft(parsed.secondsLeft);
      } catch {}
    }
  }, []);

  // 저장
  useEffect(() => {
    localStorage.setItem(
      LOCAL_KEY,
      JSON.stringify({
        subjects,
        totalMinutes,
        allocation,
        history,
        currentIdx,
        secondsLeft,
      })
    );
  }, [subjects, totalMinutes, allocation, history, currentIdx, secondsLeft]);

  /** 계획 생성 */
  const generatePlan = () => {
    const alloc = computeAllocation(subjects, totalMinutes);
    setAllocation(alloc);
    setCurrentIdx(0);
    setRunning(false);
    clearInterval(timerRef.current);
    setSecondsLeft(alloc.length ? alloc[0].minutes * 60 : 0);
    // 오늘 계획치 저장
    setHistory((prev) => ({
      ...prev,
      [today]: { planned: totalMinutes, actual: prev[today]?.actual || 0 },
    }));
  };

  /** 타이머 */
  useEffect(() => {
    if (allocation[currentIdx]) {
      setSecondsLeft(allocation[currentIdx].minutes * 60);
    }
    // eslint-disable-next-line
  }, [currentIdx]);

  const startTimer = () => {
    if (!allocation[currentIdx]) return;
    setRunning(true);
    clearInterval(timerRef.current);
    timerRef.current = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          // 현재 과목 완료 → 히스토리 반영
          const finishedMin = allocation[currentIdx].minutes;
          setHistory((prevH) => ({
            ...prevH,
            [today]: {
              planned: prevH[today]?.planned || totalMinutes,
              actual: (prevH[today]?.actual || 0) + finishedMin,
            },
          }));
          clearInterval(timerRef.current);
          setRunning(false);
          setCurrentIdx((idx) => {
            if (idx < allocation.length - 1) return idx + 1;
            return idx;
          });
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  };

  const pauseTimer = () => {
    setRunning(false);
    clearInterval(timerRef.current);
  };
  const resetTimer = () => {
    if (allocation[currentIdx])
      setSecondsLeft(allocation[currentIdx].minutes * 60);
  };
  const nextSubject = () => {
    setRunning(false);
    clearInterval(timerRef.current);
    setCurrentIdx((idx) => Math.min(idx + 1, allocation.length - 1));
  };

  /** 과목 추가/수정/삭제 */
  const addSubject = () => {
    const name = prompt("과목 이름:");
    if (!name) return;
    const difficulty = Number(prompt("난이도(1~5):", "3")) || 3;
    const confidence = Number(prompt("자신감(1~5):", "3")) || 3;
    const examDate = prompt("시험일(YYYY-MM-DD, 선택):", "") || "";
    setSubjects((prev) => [
      ...prev,
      {
        id: uuid(),
        name: name.trim(),
        difficulty,
        confidence,
        examDate,
      },
    ]);
  };
  const editSubject = (id) => {
    const s = subjects.find((x) => x.id === id);
    if (!s) return;
    const name = prompt("과목 이름:", s.name) || s.name;
    const difficulty =
      Number(prompt("난이도(1~5):", String(s.difficulty))) || s.difficulty;
    const confidence =
      Number(prompt("자신감(1~5):", String(s.confidence))) || s.confidence;
    const examDate = prompt("시험일(YYYY-MM-DD):", s.examDate || "") || s.examDate || "";
    setSubjects((prev) =>
      prev.map((x) =>
        x.id === id
          ? {
              ...x,
              name: name.trim(),
              difficulty,
              confidence,
              examDate,
            }
          : x
      )
    );
  };
  const removeSubject = (id) =>
    setSubjects(subjects.filter((s) => s.id !== id));

  /** 원 그래프 */
  const renderPie = () => {
    if (!allocation.length)
      return <p style={{ color: theme.sub }}>아직 계획이 없습니다.</p>;
    const total = allocation.reduce((s, a) => s + a.minutes, 0);
    let cum = 0;
    return (
      <svg viewBox="0 0 32 32" width="260" height="260">
        {allocation.map((a, idx) => {
          const value = a.minutes / total;
          const start = cum;
          cum += value;
          const [sx, sy] = [
            Math.cos(2 * Math.PI * start),
            Math.sin(2 * Math.PI * start),
          ];
          const [ex, ey] = [
            Math.cos(2 * Math.PI * cum),
            Math.sin(2 * Math.PI * cum),
          ];
          const largeArc = value > 0.5 ? 1 : 0;
          const isActive = idx === currentIdx;
          const d = `
            M 16 16
            L ${16 + sx * 16} ${16 + sy * 16}
            A 16 16 0 ${largeArc} 1 ${16 + ex * 16} ${16 + ey * 16}
            Z
          `;
          return (
            <path
              key={a.id}
              d={d}
              fill={COLORS[idx % COLORS.length]}
              stroke={isActive ? theme.pieStroke : "none"}
              strokeWidth={isActive ? 0.5 : 0}
              style={{ opacity: isActive ? 1 : 0.78, transition: "opacity .2s" }}
            />
          );
        })}
      </svg>
    );
  };

  /** 수평 타임라인 (지하철 노선 느낌) */
  const renderTimeline = () => {
    if (!allocation.length) return null;
    const total = allocation.reduce((s, a) => s + a.minutes, 0);
    return (
      <div style={{ width: "100%", marginTop: 10 }}>
        <div
          style={{
            height: 6,
            background: theme.border,
            borderRadius: 999,
            position: "relative",
          }}
        >
          <div style={{ display: "flex", position: "absolute", inset: 0 }}>
            {allocation.map((a, idx) => (
              <div
                key={a.id}
                title={`${a.name} ${a.minutes}분`}
                style={{
                  width: `${(a.minutes / total) * 100}%`,
                  background: COLORS[idx % COLORS.length],
                  opacity: idx === currentIdx ? 1 : 0.5,
                  borderRadius:
                    idx === 0
                      ? "999px 0 0 999px"
                      : idx === allocation.length - 1
                      ? "0 999px 999px 0"
                      : 0,
                }}
              />
            ))}
          </div>
        </div>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            marginTop: 6,
            fontSize: 12,
            color: theme.sub,
          }}
        >
          {allocation.map((a, idx) => (
            <div
              key={a.id}
              style={{
                textAlign: "center",
                width: `${(a.minutes / total) * 100}%`,
              }}
            >
              {idx === currentIdx ? <b>{a.name}</b> : a.name}
            </div>
          ))}
        </div>
      </div>
    );
  };

  /** 주간 보드 & 습관 점수 */
  const weekKeys = (() => {
    const d = new Date();
    const day = d.getDay(); // 0=Sun
    const start = new Date(d);
    start.setDate(d.getDate() - day); // 이번주 일요일
    const keys = [];
    for (let i = 0; i < 7; i++) {
      const dt = new Date(start);
      dt.setDate(start.getDate() + i);
      keys.push(
        `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`
      );
    }
    return keys;
  })();
  const plannedToday = history[today]?.planned || 0;
  const actualToday = history[today]?.actual || 0;
  const habitScore = plannedToday
    ? Math.min(100, Math.round((actualToday / plannedToday) * 100))
    : 0;

  // 연속 80% 이상 달성 스택 계산
  const streakDays = (() => {
    let cnt = 0;
    for (let i = weekKeys.length - 1; i >= 0; i--) {
      const k = weekKeys[i];
      const p = history[k]?.planned || 0;
      const a = history[k]?.actual || 0;
      if (p > 0 && a / p >= 0.8) cnt++;
      else if (k !== today) cnt = 0; // 오늘은 진행중으로 유예
    }
    return cnt;
  })();

  // 가장 급한 과목 이름
  const urgent = (() => {
    if (!subjects.length) return null;
    const scored = subjects
      .map((s) => {
        const du = daysUntil(s.examDate);
        const urgency = du === null ? 0 : Math.max(0, Math.min(1, (30 - du) / 30));
        return { name: s.name, score: urgency };
      })
      .sort((a, b) => b.score - a.score);
    return scored[0]?.score > 0 ? scored[0].name : null;
  })();

  const totalPlanned = allocation.reduce((s, a) => s + a.minutes, 0);
  const doneSeconds = (history[today]?.actual || 0) * 60;
  const progress = totalPlanned
    ? Math.min(1, doneSeconds / (totalPlanned * 60))
    : 0;
  const behindPercent = totalPlanned
    ? Math.max(0, Math.round((1 - progress) * 100))
    : 100;
  const motiv = motivationalLine({
    progress,
    mostUrgentName: urgent,
    streakDays,
    behindPercent,
  });

  /** UI */
  const fmtTime = (s) => `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;

  return (
    <div
      style={{
        fontFamily: "sans-serif",
        background: theme.bg,
        minHeight: "100vh",
        padding: 20,
        color: theme.text,
      }}
    >
      {/* 헤더 */}
      <div
        style={{
          maxWidth: 1120,
          margin: "0 auto",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <div>
          <h1 style={{ margin: 0, color: theme.primary }}>타임핏 (TimeFit)</h1>
          <div style={{ color: theme.sub, fontSize: 14 }}>
            가중치 분배 · 타임라인 · 주간 보드 · 동기부여
          </div>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <input
            type="number"
            min={30}
            step={10}
            value={totalMinutes}
            onChange={(e) =>
              setTotalMinutes(Math.max(10, Number(e.target.value) || 0))
            }
            style={{
              padding: "6px 10px",
              borderRadius: 8,
              border: `1px solid ${theme.border}`,
              width: 110,
            }}
            title="총 공부 시간(분)"
          />
          <button
            onClick={generatePlan}
            style={{
              padding: "8px 12px",
              borderRadius: 10,
              border: "none",
              background: theme.primary,
              color: "#fff",
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            계획 생성
          </button>
        </div>
      </div>

      {/* 상단 2칸: 과목 관리 / 원그래프+타임라인 */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          maxWidth: 1120,
          margin: "16px auto 0",
        }}
      >
        <Card title="과목 관리 (가중치)">
          <ul style={{ listStyle: "none", padding: 0 }}>
            {subjects.map((s, idx) => (
              <li
                key={s.id}
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr repeat(3,80px) 110px",
                  gap: 8,
                  alignItems: "center",
                  padding: "8px 10px",
                  marginBottom: 8,
                  background: theme.chip,
                  borderRadius: 10,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span
                    style={{
                      display: "inline-block",
                      width: 12,
                      height: 12,
                      background: COLORS[idx % COLORS.length],
                      borderRadius: 3,
                    }}
                  />
                  <b>{s.name}</b>
                </div>
                <div>난이도: {s.difficulty}</div>
                <div>자신감: {s.confidence}</div>
                <div>{s.examDate ? `시험일: ${s.examDate}` : "시험일: -"} </div>
                <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                  <button
                    onClick={() => editSubject(s.id)}
                    style={{
                      padding: "6px 10px",
                      borderRadius: 8,
                      border: `1px solid ${theme.border}`,
                      background: "#fff",
                      cursor: "pointer",
                    }}
                  >
                    수정
                  </button>
                  <button
                    onClick={() => removeSubject(s.id)}
                    style={{
                      padding: "6px 10px",
                      borderRadius: 8,
                      border: "none",
                      background: theme.warn,
                      color: "#fff",
                      cursor: "pointer",
                    }}
                  >
                    삭제
                  </button>
                </div>
              </li>
            ))}
          </ul>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              onClick={addSubject}
              style={{
                padding: "8px 12px",
                borderRadius: 10,
                border: "none",
                background: theme.accent,
                color: "#fff",
                cursor: "pointer",
              }}
            >
              과목 추가
            </button>
            <button
              onClick={() => setSubjects([])}
              style={{
                padding: "8px 12px",
                borderRadius: 10,
                border: `1px solid ${theme.border}`,
                background: "#fff",
                cursor: "pointer",
              }}
            >
              모두 비우기
            </button>
          </div>
        </Card>

        <Card title="오늘의 계획 (원 그래프 + 집중 맵)">
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
            {renderPie()}
            {renderTimeline()}
            <ul style={{ listStyle: "none", padding: 0, marginTop: 12 }}>
              {allocation.map((a, idx) => (
                <li key={a.id} style={{ margin: "4px 0", color: theme.text }}>
                  <span
                    style={{
                      display: "inline-block",
                      width: 12,
                      height: 12,
                      background: COLORS[idx % COLORS.length],
                      marginRight: 8,
                      borderRadius: 3,
                    }}
                  />
                  {idx === currentIdx ? <b>{a.name}</b> : a.name}: {a.minutes}분
                </li>
              ))}
            </ul>
          </div>
        </Card>
      </div>

      {/* 하단: 타이머 + 주간 보드 + 멘트 */}
      <div style={{ display: "flex", flexWrap: "wrap", maxWidth: 1120, margin: "0 auto" }}>
        <Card title="실행 · 타이머">
          {allocation.length ? (
            <div style={{ textAlign: "center" }}>
              <div style={{ color: theme.sub, marginBottom: 6 }}>
                {allocation[currentIdx]?.name || "완료됨"}
              </div>
              <div style={{ fontSize: 48, fontWeight: 800, marginBottom: 12 }}>
                {fmtTime(secondsLeft)}
              </div>
              <div style={{ display: "flex", gap: 8, justifyContent: "center" }}>
                {!running ? (
                  <button
                    onClick={startTimer}
                    style={{
                      padding: "10px 16px",
                      borderRadius: 10,
                      border: "none",
                      background: theme.accent,
                      color: "#fff",
                      cursor: "pointer",
                    }}
                  >
                    시작
                  </button>
                ) : (
                  <button
                    onClick={pauseTimer}
                    style={{
                      padding: "10px 16px",
                      borderRadius: 10,
                      border: "none",
                      background: "#f59e0b",
                      color: "#fff",
                      cursor: "pointer",
                    }}
                  >
                    일시정지
                  </button>
                )}
                <button
                  onClick={resetTimer}
                  style={{
                    padding: "10px 16px",
                    borderRadius: 10,
                    border: `1px solid ${theme.border}`,
                    background: "#fff",
                    cursor: "pointer",
                  }}
                >
                  리셋
                </button>
                <button
                  onClick={nextSubject}
                  style={{
                    padding: "10px 16px",
                    borderRadius: 10,
                    border: `1px solid ${theme.border}`,
                    background: "#fff",
                    cursor: "pointer",
                  }}
                >
                  다음
                </button>
              </div>
              <div style={{ marginTop: 10, color: theme.sub, fontSize: 14 }}>
                계획 총 {totalPlanned}분 · 오늘 완료 {actualToday}분 · 습관 점수 <b>{habitScore}%</b>
              </div>
            </div>
          ) : (
            <div style={{ color: theme.sub }}>먼저 위에서 계획을 생성하세요.</div>
          )}
        </Card>

        <Card title="주간 보드 (계획 대비 실제)">
          <div style={{ display: "flex", alignItems: "flex-end", gap: 10, height: 120 }}>
            {weekKeys.map((k) => {
              const p = history[k]?.planned || 0;
              const a = history[k]?.actual || 0;
              const ratio = p ? Math.min(1, a / p) : 0;
              return (
                <div key={k} title={`${k}\n계획 ${p}분 / 실제 ${a}분`} style={{ flex: 1, textAlign: "center" }}>
                  <div
                    style={{
                      height: `${Math.round(ratio * 100)}%`,
                      background: ratio >= 0.8 ? theme.accent : theme.primary,
                      borderRadius: 8,
                    }}
                  />
                  <div style={{ marginTop: 6, fontSize: 12, color: theme.sub }}>
                    {k.slice(5)}
                  </div>
                </div>
              );
            })}
          </div>
          <div style={{ marginTop: 8, color: theme.sub, fontSize: 14 }}>
            연속 80% 달성: <b>{streakDays}</b>일
          </div>
        </Card>
      </div>

      {/* 동기부여 멘트 */}
      <div style={{ maxWidth: 1120, margin: "0 auto" }}>
        <Card>
          <div style={{ fontSize: 16 }}>
            <span style={{ marginRight: 8 }}>💬</span>
            {motiv}
          </div>
        </Card>
      </div>
    </div>
  );
}
