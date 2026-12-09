"use client";

import { useState } from "react";
import { formatDate } from "@/lib/client/api";
import { FACT_DEFINITIONS, definitionFor } from "@/lib/domain/facts";
import {
  FACT_SOURCE_LABEL,
  FACT_STATUS_LABEL,
  type Fact,
  type FactKind,
  type FactSource,
  type ProjectBundle,
} from "@/lib/domain/types";

interface Props {
  bundle: ProjectBundle;
  busy: string | null;
  onAdd: (input: Record<string, unknown>) => void;
  onUpdate: (factId: string, patch: Record<string, unknown>) => void;
}

const STATUS_CHIP: Record<Fact["status"], string> = {
  approved: "chip chip-approved",
  unverified: "chip chip-draft",
  conflict: "chip chip-block",
  rejected: "chip",
};

export default function FactsPanel({ bundle, busy, onAdd, onUpdate }: Props) {
  const [kind, setKind] = useState<FactKind>("sku");
  const [label, setLabel] = useState(definitionFor("sku")?.label ?? "SKU");
  const [value, setValue] = useState("");
  const [unit, setUnit] = useState("");
  const [source, setSource] = useState<FactSource>("seller_input");
  const [evidence, setEvidence] = useState("");
  const [edits, setEdits] = useState<Record<string, string>>({});

  function changeKind(next: FactKind) {
    setKind(next);
    setLabel(definitionFor(next)?.label ?? next);
  }

  function submit() {
    if (!value.trim()) return;
    onAdd({ kind, label: label.trim() || kind, value: value.trim(), unit: unit.trim() || null, source, evidence: evidence.trim() || null });
    setValue("");
    setUnit("");
    setEvidence("");
  }

  const ordered = [...bundle.facts].sort((a, b) => {
    const order = FACT_DEFINITIONS.map((definition) => definition.kind);
    return order.indexOf(a.kind) - order.indexOf(b.kind);
  });

  return (
    <div className="stack" data-testid="facts-panel">
      <h2 style={{ margin: 0 }}>상품 정보</h2>
      <p className="small muted">
        승인한 값만 상세페이지에 쓰입니다. 사진에 인쇄된 글자(OCR)에서 읽은 값은 <b>후보</b>일 뿐이며, <b>승인</b>해야
        확정됩니다. 필요 없는 후보는 <b>사용 안 함</b>으로 내려 주세요.
      </p>

      <div className="fact-row" data-testid="fact-form">
        <label className="field">
          <span>항목</span>
          <select value={kind} onChange={(event) => changeKind(event.target.value as FactKind)} data-testid="fact-kind">
            {FACT_DEFINITIONS.map((definition) => (
              <option value={definition.kind} key={definition.kind}>
                {definition.label}
                {definition.required ? " (필수)" : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>표시 이름</span>
          <input type="text" value={label} onChange={(event) => setLabel(event.target.value)} data-testid="fact-label" />
        </label>
        <div className="row">
          <label className="field" style={{ flex: 2 }}>
            <span>값</span>
            <input
              type="text"
              value={value}
              onChange={(event) => setValue(event.target.value)}
              placeholder={definitionFor(kind)?.hint}
              data-testid="fact-value"
            />
          </label>
          <label className="field" style={{ flex: 1 }}>
            <span>단위</span>
            <input type="text" value={unit} onChange={(event) => setUnit(event.target.value)} placeholder="예: mL" />
          </label>
        </div>
        <label className="field">
          <span>출처</span>
          <select value={source} onChange={(event) => setSource(event.target.value as FactSource)} data-testid="fact-source">
            {(Object.keys(FACT_SOURCE_LABEL) as FactSource[]).map((item) => (
              <option value={item} key={item}>
                {FACT_SOURCE_LABEL[item]}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>근거 위치</span>
          <input
            type="text"
            value={evidence}
            onChange={(event) => setEvidence(event.target.value)}
            placeholder="예: 라벨 앞면, 공급사 견적서 2쪽"
            data-testid="fact-evidence"
          />
        </label>
        <button type="button" className="btn btn-small" onClick={submit} disabled={busy !== null} data-testid="add-fact">
          사실 추가
        </button>
      </div>

      {ordered.length === 0 && <p className="small muted">아직 입력한 사실이 없습니다.</p>}

      <div className="stack" data-testid="fact-list">
        {ordered.map((fact) => {
          const current = edits[fact.id] ?? fact.value;
          const changed = current.trim() !== fact.value;
          return (
            <div className={`fact-row ${fact.status === "conflict" ? "conflict" : ""}`} key={fact.id} data-testid={`fact-${fact.kind}`}>
              <div className="label">
                <span>
                  {fact.label}
                  {definitionFor(fact.kind)?.required && <span className="chip chip-block" style={{ marginLeft: 6 }}>필수</span>}
                </span>
                <span className="row" style={{ gap: 6 }}>
                  {fact.source === "ocr" && (
                    <span className="chip" style={{ background: "rgba(47,125,225,0.12)", color: "#1f4d8f" }} data-testid={`ocr-badge-${fact.kind}`}>
                      사진 속 글자(OCR)
                    </span>
                  )}
                  <span className={STATUS_CHIP[fact.status]}>{FACT_STATUS_LABEL[fact.status]}</span>
                </span>
              </div>

              {fact.status === "conflict" ? (
                <div className="stack">
                  <div className="value">
                    승인값: <strong>{fact.value}{fact.unit ? ` ${fact.unit}` : ""}</strong>
                  </div>
                  <div className="value" style={{ color: "#b3261e" }}>
                    새 제안: <strong>{fact.conflictValue}</strong>
                  </div>
                  <div className="row">
                    <button
                      type="button"
                      className="btn btn-small"
                      disabled={busy !== null}
                      onClick={() => onUpdate(fact.id, { value: fact.value, approve: true })}
                      data-testid={`keep-${fact.kind}`}
                    >
                      기존 값 유지
                    </button>
                    <button
                      type="button"
                      className="btn btn-small btn-primary"
                      disabled={busy !== null}
                      onClick={() => onUpdate(fact.id, { value: fact.conflictValue ?? fact.value, approve: true })}
                      data-testid={`accept-conflict-${fact.kind}`}
                    >
                      제안 값 승인
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="value">
                    <strong>
                      {fact.value}
                      {fact.unit ? ` ${fact.unit}` : ""}
                    </strong>
                  </div>
                  <div className="row">
                    <input
                      type="text"
                      value={current}
                      aria-label={`${fact.label} 값 수정`}
                      onChange={(event) => setEdits({ ...edits, [fact.id]: event.target.value })}
                      style={{ flex: 1, minWidth: 120 }}
                      data-testid={`fact-input-${fact.kind}`}
                    />
                    <button
                      type="button"
                      className="btn btn-small"
                      disabled={busy !== null}
                      onClick={() => onUpdate(fact.id, { value: current })}
                      data-testid={`save-fact-${fact.kind}`}
                    >
                      값 저장
                    </button>
                    <button
                      type="button"
                      className={`btn btn-small ${fact.status === "approved" ? "" : "btn-primary"}`}
                      disabled={busy !== null || !current.trim()}
                      onClick={() => onUpdate(fact.id, { value: current, approve: true })}
                      data-testid={`approve-fact-${fact.kind}`}
                    >
                      {fact.status === "approved" ? (changed ? "승인값 변경" : "승인 유지") : "승인"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-small"
                      disabled={busy !== null}
                      onClick={() => onUpdate(fact.id, { value: current, reject: true })}
                      data-testid={`reject-fact-${fact.kind}`}
                      title="이 후보를 페이지·검수에서 뺍니다"
                    >
                      {fact.status === "rejected" ? "되돌리기" : "사용 안 함"}
                    </button>
                  </div>
                </>
              )}

              <div className="source">
                {FACT_SOURCE_LABEL[fact.source]}
                {fact.evidence ? ` · ${fact.evidence}` : ""} · 수정 {formatDate(fact.updatedAt)}
                {fact.previousValue ? ` · 이전 값 ${fact.previousValue}` : ""}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
