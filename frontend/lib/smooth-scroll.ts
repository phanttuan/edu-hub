/**
 * Cuộn mượt tới vị trí `targetY` bằng requestAnimationFrame (easeInOutCubic: tăng tốc nhẹ → lướt → giảm tốc).
 * Tự vẽ thay vì dùng `behavior: "smooth"` gốc để hiệu ứng luôn giống nhau trên mọi trình duyệt
 * (kể cả khi Windows tắt "Animation effects" — khi đó cuộn gốc sẽ nhảy thẳng, trông như tải lại trang).
 */
export function smoothScrollTo(targetY: number, onDone?: () => void) {
  const startY = window.scrollY;
  const distance = targetY - startY;
  if (Math.abs(distance) < 4) {
    window.scrollTo(0, targetY);
    onDone?.();
    return;
  }

  // Thời lượng theo quãng đường: 650ms – 950ms
  const duration = Math.min(Math.max(Math.abs(distance) * 0.45, 650), 950);
  const startTime = performance.now();

  const step = (now: number) => {
    const progress = Math.min((now - startTime) / duration, 1);
    const ease = progress < 0.5 ? 4 * progress ** 3 : 1 - Math.pow(-2 * progress + 2, 3) / 2;
    window.scrollTo(0, startY + distance * ease);
    if (progress < 1) requestAnimationFrame(step);
    else onDone?.();
  };
  requestAnimationFrame(step);
}

/**
 * Bấm logo (header / footer): đang ở trang chủ thì lướt mượt lên đầu trang thay vì tải lại,
 * đồng thời xóa #hash (vd. #roles) khỏi URL; ở trang khác thì để link về trang chủ như bình thường.
 */
export function handleLogoClick(e: { preventDefault(): void }, pathname: string | null) {
  if (pathname !== "/") return;
  e.preventDefault();
  smoothScrollTo(0, () => {
    if (window.location.hash) history.replaceState(null, "", window.location.pathname + window.location.search);
  });
}
