import { describe, expect, it } from "vitest";
import { CREDIT_PACKS, PLANS } from "@/lib/domain/phase23";
import { OPS_SETTINGS_KEY } from "@/lib/domain/adminOps";
import { planOverview } from "@/lib/plans/service";
import { testContext } from "./helpers";

/** 실서버 실측: Gemini 무료 분석 + OpenAI gpt-image-2 이미지 3장 + 카피 생성 1건 ≈ 800원 */
const COST_PER_PROJECT_KRW = 800;
/** 국내 PG 카드 수수료 평균 3.3% (부가세 포함 결제액 기준) */
const PG_FEE_RATE = 0.033;

describe("요금제 정책", () => {
  it("무료 0원 / 스타터 19,900원 / 프로 49,000원 / 에이전시 129,000원 4단계다", () => {
    expect(PLANS.map((plan) => plan.id)).toEqual(["free", "starter", "pro", "agency"]);
    expect(PLANS.map((plan) => plan.priceKrw)).toEqual([0, 19_900, 49_000, 129_000]);
    expect(PLANS.map((plan) => plan.monthlyProjects)).toEqual([1, 10, 30, 100]);
    expect(PLANS.filter((plan) => plan.recommended).map((plan) => plan.id)).toEqual(["pro"]);
  });

  it("건당 단가가 2,500원 미만이라 추가 충전보다 플랜이 유리하다", () => {
    for (const plan of PLANS.filter((item) => item.priceKrw > 0)) {
      const unit = plan.priceKrw / plan.monthlyProjects;
      expect(unit).toBeLessThan(2_500);
    }
  });

  it("유료 플랜은 AI 원가와 PG 수수료를 빼고도 마진이 20% 이상 남는다", () => {
    for (const plan of PLANS.filter((item) => item.priceKrw > 0)) {
      const supply = plan.priceKrw / 1.1; // 부가세 제외 매출
      const pgFee = plan.priceKrw * PG_FEE_RATE;
      const aiCost = plan.monthlyProjects * COST_PER_PROJECT_KRW;
      const profit = supply - pgFee - aiCost;
      expect(profit, `${plan.id} 마진`).toBeGreaterThan(0);
      expect(profit / supply, `${plan.id} 마진율`).toBeGreaterThan(0.2);
    }
  });

  it("충전은 1건 2,500원 / 10건 19,000원이고 원가보다 비싸다", () => {
    expect(CREDIT_PACKS.map((pack) => [pack.count, pack.priceKrw])).toEqual([
      [1, 2_500],
      [10, 19_000],
    ]);
    for (const pack of CREDIT_PACKS) {
      expect(pack.priceKrw).toBeGreaterThan(pack.count * COST_PER_PROJECT_KRW);
    }
  });

  it("크레딧은 이월되지 않고 당월에만 쓴다", () => {
    const { repos } = testContext();

    // 예전에 이월 설정을 저장해 둔 DB 도 이월 문구를 다시 만들지 않는다.
    repos.settings.set(OPS_SETTINGS_KEY, JSON.stringify({ creditRollover: true }));
    const rules = planOverview(repos, "unit-owner-plan-rollover").creditRules.join(" ");
    expect(rules).toContain("이월되지 않고");
    expect(rules).not.toContain("100%까지");
    expect(rules).not.toContain("다음 달로 이월 (");
  });
});
