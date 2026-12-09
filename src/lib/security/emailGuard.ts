/**
 * 가입 이메일 검사.
 *
 * - 일회용(임시) 메일 도메인으로는 가입할 수 없다.
 * - 점(.)·플러스(+) 별칭으로 같은 메일함을 여러 번 가입하는 것을 막는다.
 *   (예: seller@gmail.com / s.e.l.l.e.r@gmail.com / seller+1@gmail.com 은 같은 사람)
 */

export const DISPOSABLE_EMAIL_MESSAGE =
  "일회용 이메일이나 중복 변형 주소로는 가입할 수 없습니다. 실제 사용 중인 이메일을 입력해 주세요.";

/**
 * 대표적인 일회용·임시 메일 도메인(하위 도메인 포함 차단).
 * 실제로 쓰이는 메일 서비스(gmail.com, naver.com 등)는 넣지 않는다.
 */
const DISPOSABLE_DOMAINS: readonly string[] = [
  "mailinator.com",
  "mailinator.net",
  "mailinator2.com",
  "10minutemail.com",
  "10minutemail.net",
  "10minutemail.org",
  "guerrillamail.com",
  "guerrillamail.net",
  "guerrillamail.org",
  "guerrillamail.biz",
  "guerrillamail.de",
  "sharklasers.com",
  "grr.la",
  "spam4.me",
  "tempmail.com",
  "tempmail.net",
  "tempmail.org",
  "temp-mail.org",
  "temp-mail.io",
  "tempr.email",
  "yopmail.com",
  "yopmail.net",
  "yopmail.fr",
  "yopmail.org",
  "dispostable.com",
  "trashmail.com",
  "trashmail.de",
  "trashmail.net",
  "getnada.com",
  "nada.email",
  "mohmal.com",
  "maildrop.cc",
  "mailnesia.com",
  "mailcatch.com",
  "fakeinbox.com",
  "mintemail.com",
  "mytemp.email",
  "throwawaymail.com",
  "discard.email",
  "emailondeck.com",
  "moakt.com",
  "burnermail.io",
  "luxusmail.org",
  "mail-temp.com",
  "inboxkitten.com",
  "emailnator.com",
  "mail7.io",
  "dropmail.me",
  "vomoto.com",
  "mailsac.com",
  "harakirimail.com",
  "mailpoof.com",
  "tempail.com",
  "tempmailaddress.com",
  "throwaway.email",
  "spambog.com",
  "trbvm.com",
  "byom.de",
  "mailslurp.com",
  "1secmail.com",
  "1secmail.net",
  "1secmail.org",
  "1secmail.cc",
  "1secmail.xyz",
  "wwjmp.com",
  "esiix.com",
  "xojxe.com",
  "yoggm.com",
  "mail.tm",
  "mail.gw",
  "guerrillamailblock.com",
  "pokemail.net",
  "spam.la",
  "mohmal.im",
  "mohmal.in",
  "getairmail.com",
  "tempsky.com",
  "tmail.ws",
  "internxt.com",
  "tempinbox.com",
  "fakemail.net",
  "emailfake.com",
  "generator.email",
  "mailtemp.net",
  "tempemail.co",
  "tempmailo.com",
  "mytempemail.com",
  "throwawaymail.io",
  "anonbox.net",
  "incognitomail.com",
  "mailnull.com",
  "spamgourmet.com",
  "trash-mail.com",
  "wegwerfemail.de",
  "einrot.com",
  "jetable.org",
  "throwam.com",
  "mailmetrash.com",
  "tempemailgen.com",
  "mailsac.io",
  "tempmailgen.com",
  "tempmails.net",
  "tmpmail.net",
  "tmpmail.org",
  "mintemail.io",
  "disposable.email",
  "getnada.cc",
  "nada.com",
  "30minutemail.com",
  "hourmail.com",
  "maildu.de",
  "mailede.com",
  "crazymailing.com",
];

const DISPOSABLE = new Set(DISPOSABLE_DOMAINS);

const EMAIL_FORMAT = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isEmailFormatOk(email: string): boolean {
  return EMAIL_FORMAT.test(email);
}

export function emailDomain(email: string): string {
  const normalized = normalizeEmail(email);
  const at = normalized.lastIndexOf("@");
  return at === -1 ? "" : normalized.slice(at + 1);
}

/** 일회용 메일 도메인(하위 도메인 포함)인지 */
export function isDisposableEmail(email: string): boolean {
  const domain = emailDomain(email);
  if (!domain) return false;
  if (DISPOSABLE.has(domain)) return true;
  for (const blocked of DISPOSABLE) {
    if (domain.endsWith(`.${blocked}`)) return true;
  }
  return false;
}

/**
 * 같은 메일함으로 들어오는 주소를 하나로 모은다.
 * - 모든 도메인: `+태그` 제거 (user+1@x.com → user@x.com)
 * - Gmail(googlemail.com 포함): 점(.) 제거 + 도메인 통일
 */
export function canonicalEmail(email: string): string {
  const normalized = normalizeEmail(email);
  const at = normalized.lastIndexOf("@");
  if (at === -1) return normalized;
  let local = normalized.slice(0, at);
  const domain = normalized.slice(at + 1);
  const plus = local.indexOf("+");
  if (plus > 0) local = local.slice(0, plus);
  const isGoogle = domain === "gmail.com" || domain === "googlemail.com";
  if (isGoogle) local = local.replace(/\./g, "");
  return `${local}@${isGoogle ? "gmail.com" : domain}`;
}

export function canonicalEmailKey(email: string): string {
  return `email-canonical:${canonicalEmail(email)}`;
}
