import { useId } from "react";

export type AvatarState = "idle" | "still" | "working" | "listening" | "speaking";

/**
 * Mila's mark: the agent orb with a folder's front flap and two eyes. Never a face beyond the eyes, never red.
 * Below 32 px only the disc and eyes are drawn (24 grid); from 32 px the folder edge appears (64 grid).
 */
export function AgentAvatar({ size = 28, state = "still" }: { size?: number; state?: AvatarState }) {
  const id = useId().replace(/:/g, "");
  const small = size < 32;
  const box = small ? 24 : 64;
  const r = box / 2;
  return (
    <span className={`ui-mila ui-mila--${state}`} style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox={`0 0 ${box} ${box}`} width={size} height={size}>
        <defs>
          <linearGradient id={`g${id}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#ff7a7a" />
            <stop offset="0.32" stopColor="#ffbc74" />
            <stop offset="0.58" stopColor="#a8a29e" />
            <stop offset="1" stopColor="#498fff" />
          </linearGradient>
          <clipPath id={`c${id}`}><circle cx={r} cy={r} r={r} /></clipPath>
        </defs>
        <g clipPath={`url(#c${id})`}>
          <rect width={box} height={box} fill={`url(#g${id})`} />
          {!small && (
            <>
              <path d="M0 0H64V21H34C30 21 30 28 26 28H0Z" fill="#000" opacity="0.16" />
              <path d="M0 28H26C30 28 30 21 34 21H64" fill="none" stroke="#fff" strokeOpacity="0.22"
                strokeWidth="1" vectorEffect="non-scaling-stroke" />
            </>
          )}
        </g>
        <g className="ui-mila-eyes">
          {small ? (
            <>
              <rect x="8.5" y="9.75" width="2" height="4.5" rx="1" />
              <rect x="13.5" y="9.75" width="2" height="4.5" rx="1" />
            </>
          ) : (
            <>
              <rect x="23" y="35" width="4" height="8" rx="2" />
              <rect x="37" y="35" width="4" height="8" rx="2" />
            </>
          )}
        </g>
      </svg>
    </span>
  );
}
