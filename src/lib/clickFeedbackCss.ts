/**
 * The look of click feedback (src/lib/clickFeedback.ts), shared by the app (globals.css imports the
 * same rules, kept in step by a test) and the sandbox frame (INTERACTION_CSS). Uses --fb-color (the
 * button's own text colour, set while it shows) so the spinner and tick match every button style.
 */
const CHECK = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M20 6 9 17l-5-5'/%3E%3C/svg%3E")`;

export function clickFeedbackCss(bad: string): string {
  return `
:where(button, [role=button]):not(:disabled):not([aria-disabled=true]):active { transform: translateY(0.5px) scale(0.98); }
[data-fb=busy], [data-fb=done] { color: transparent !important; }
[data-fb=busy] > *, [data-fb=done] > * { visibility: hidden; }
[data-fb=busy] { pointer-events: none; cursor: progress; }
[data-fb=busy]::after, [data-fb=done]::after { content: ""; position: absolute; inset: 0; margin: auto; width: 14px; height: 14px; visibility: visible; }
[data-fb=busy]::after { box-sizing: border-box; border-radius: 9999px; border: 2px solid var(--fb-color, currentColor); border-right-color: transparent; animation: fb-spin 0.7s linear infinite; }
[data-fb=done]::after { background: var(--fb-color, currentColor); -webkit-mask: ${CHECK} center / contain no-repeat; mask: ${CHECK} center / contain no-repeat; animation: fb-pop 0.25s ease-out; }
[data-fb=error] { animation: fb-shake 0.35s; box-shadow: 0 0 0 2px ${bad} !important; }
@keyframes fb-spin { to { transform: rotate(360deg); } }
@keyframes fb-pop { from { transform: scale(0.4); opacity: 0; } }
@keyframes fb-shake { 25% { transform: translateX(-3px); } 75% { transform: translateX(3px); } }
@media (prefers-reduced-motion: reduce) { [data-fb=error], [data-fb=done]::after { animation: none; } [data-fb=busy]::after { animation-duration: 1.6s; } }`;
}
