import type { ProductAnalysis } from "./productAnalysis";
import type { PersuasionCopy, SalesCopy } from "./salesCopy";
import { buildCategoryPlan } from "@/lib/domain/productCategory";

/**
 * 13섹션 설득 구조의 카피를 항상 "13칸이 다 찬" 상태로 만든다.
 *
 * AI 가 persuasion 을 다 돌려주면 그대로 쓰고, 빠진 섹션은 이미 만든 카피
 * (후킹·특장점·배송/교환 안내)와 사진 분석 결과로만 메운다.
 * 여기서 새로운 수치·수상·후기를 만들지 않는다 — 없는 근거를 채우면 검수에서
 * 걸리고, 무엇보다 고객에게 거짓말이 된다.
 */
export function resolvePersuasion(copy: SalesCopy, analysis: ProductAnalysis): PersuasionCopy {
  const given = copy.persuasion;
  const plan = buildCategoryPlan(analysis);
  const pain = copy.hook.bullets.map((item) => item.trim()).filter(Boolean);
  const strengths = copy.points.filter((point) => point.title);

  /** AI 가 빈 배열을 주면 기본값으로 채운다 */
  const orList = <T,>(list: T[] | undefined, fallback: T[]): T[] => (list && list.length > 0 ? list : fallback);

  const firstSentence = (value: string, max = 240): string => {
    const text = value.trim();
    if (!text) return "";
    const cut = text.search(/(?<=[.!?다요])\s/);
    const sentence = cut > 0 ? text.slice(0, cut + 1) : text;
    return sentence.length > max ? `${sentence.slice(0, max - 1)}…` : sentence;
  };

  const problemCauses = orList(
    given?.problem.causes.filter((cause) => cause.title),
    pain.length > 0
      ? pain.slice(0, 3).map((item) => ({ title: item, body: "" }))
      : analysis.cautions.slice(0, 2).map((item) => ({ title: item, body: "" })),
  );

  const compareRows = orList(
    given?.compare.rows.filter((row) => row.point && row.after.length > 0),
    pain.slice(0, 3).map((item, index) => ({
      point: strengths[index]?.tag?.trim() || `POINT 0${index + 1}`,
      before: item,
      after: strengths[index]?.title ?? "",
    })),
  );

  const recommend = orList(
    given?.filter.recommend.filter(Boolean),
    [
      ...analysis.usageScenes.slice(0, 2).map((scene) => `${scene}이 필요한 분`),
      `${analysis.productType}를 처음 고르는 분`,
    ].slice(0, 4),
  );

  const caution = orList(
    given?.filter.caution.filter(Boolean),
    analysis.cautions.slice(0, 2).map((item) => `${item.replace(/[.。]$/, "")} — 이 점이 중요하면 다른 상품도 비교해 보세요`),
  );

  const riskItems = orList(
    given?.risk.items.filter((item) => item.title),
    [
      {
        title: "배송 안내",
        body: copy.shipping || "배송 일정은 판매처 안내를 확인해 주세요. 도서·산간 지역은 하루이틀 더 걸릴 수 있습니다.",
      },
      {
        title: "교환·반품",
        body:
          copy.exchange ||
          "수령 후 상품에 문제가 있으면 판매처 문의란으로 알려 주세요. 단순 변심 반품은 상품 상태를 확인한 뒤 처리됩니다.",
      },
      {
        title: "문의",
        body: "사이즈·색상·사용법이 궁금하면 문의란에 남겨 주세요. 확인되는 대로 답변드립니다.",
      },
    ],
  );

  return {
    problem: {
      title: given?.problem.title.trim() || "그래서 늘 같은 자리에서 멈췄습니다",
      body: given?.problem.body.trim() || copy.hook.body || copy.hero.subheading,
      causes: problemCauses,
    },
    story: {
      title: given?.story.title.trim() || "쓰기 전과 후",
      beforeLabel: given?.story.beforeLabel.trim() || "BEFORE",
      beforeBody: given?.story.beforeBody.trim() || copy.hook.body || copy.hero.subheading,
      afterLabel: given?.story.afterLabel.trim() || "AFTER",
      afterBody:
        given?.story.afterBody.trim() || strengths.map((point) => point.body).filter(Boolean)[0] || copy.hero.subheading,
      turn: given?.story.turn.trim() || firstSentence(copy.hook.detailBody ?? "", 160),
    },
    solution: { title: given?.solution.title.trim() || plan.galleryTitle },
    proof: {
      title: given?.proof.title.trim() || "직접 확인해 보세요",
      body: given?.proof.body.trim() || firstSentence(copy.hook.detailBody ?? ""),
      highlights: orList(
        given?.proof.highlights.filter(Boolean),
        analysis.sellingPoints.length > 0 ? analysis.sellingPoints.slice(0, 4) : analysis.details.slice(0, 4),
      ),
    },
    authority: {
      title: given?.authority.title.trim() || "만든 사람이 지킨 기준",
      body: given?.authority.body.trim() || copy.styling.body || firstSentence(copy.hook.detailBody ?? ""),
      name: given?.authority.name.trim() || "",
      role: given?.authority.role.trim() || "",
      points: orList(given?.authority.points.filter(Boolean), analysis.details.slice(0, 3)),
    },
    compare: {
      title: given?.compare.title.trim() || "무엇이 다른가요",
      beforeLabel: given?.compare.beforeLabel.trim() || "흔히 겪는 경우",
      afterLabel: given?.compare.afterLabel.trim() || "이 제품",
      rows: compareRows,
    },
    filter: {
      title: given?.filter.title.trim() || "이 제품이 맞는 사람",
      recommendTitle: given?.filter.recommendTitle.trim() || "이런 분께 맞아요",
      recommend,
      cautionTitle: given?.filter.cautionTitle.trim() || "이런 분은 천천히 보세요",
      caution,
    },
    risk: {
      title: given?.risk.title.trim() || "안심하고 받으세요",
      body: given?.risk.body.trim() || "",
      items: riskItems,
      note: given?.risk.note.trim() || "기간·조건은 판매처 정책에 따라 달라질 수 있습니다.",
    },
    cta: {
      title: given?.cta.title.trim() || copy.hero.headline || `${analysis.productNameKo} 확인하기`,
      body: given?.cta.body.trim() || copy.hero.subheading,
      buttonLabel: given?.cta.buttonLabel.trim() || "장바구니 담기",
      note: given?.cta.note.trim() || "가격·재고·배송은 판매처 안내를 확인해 주세요.",
    },
  };
}
