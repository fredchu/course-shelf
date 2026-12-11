export const RATES_MENU = [1, 1.25, 1.5, 2, 4, 8]

export function nextRate(rate: number, dir: 1 | -1): number {
  return Math.min(8, Math.max(1, dir === 1 ? rate * 2 : rate / 2))
}

// 一支影片看下來，各速度實際播了幾秒；存看最久的那個，短暫切 4 倍、8 倍跳段落不會蓋掉平常的速度
export class RateTally {
  private seconds = new Map<number, number>()
  add(rate: number, seconds: number) { this.seconds.set(rate, (this.seconds.get(rate) ?? 0) + seconds) }
  best(): number | null {
    let rate: number | null = null, most = 0
    for (const [r, s] of this.seconds) if (s > most) { rate = r; most = s }
    return most >= 10 ? rate : null
  }
}

const rateKey = (course: string) => `rate:${course}`

export function loadCourseRate(course: string): number | null {
  const rate = Number(localStorage.getItem(rateKey(course)))
  return rate >= 0.25 && rate <= 8 ? rate : null
}

export function saveCourseRate(course: string, rate: number) {
  localStorage.setItem(rateKey(course), String(rate))
}
