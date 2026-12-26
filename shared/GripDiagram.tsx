// Side view: the phone stands on its long edge, with the monitor ahead.
export function GripDiagram() {
  return (
    <svg
      className="grip-diagram"
      viewBox="0 0 280 68"
      role="img"
      aria-label="侧视图，手机长边水平，短边竖直，前方是电脑"
    >
      <g fill="currentColor" fontSize="15" textAnchor="middle">
        <text x="28" y="39">
          身体
        </text>
        <text x="251" y="39">
          电脑
        </text>
      </g>
      <g
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
      >
        <path d="M52 34h12m119 0h21m-7-7 7 7-7 7" />
        <path d="M218 6v45m0-17 6 26h-15" />
      </g>
      <rect x="73" y="9" width="101" height="50" rx="8" fill="#ff675e" />
      <rect x="77" y="13" width="93" height="42" rx="5" fill="#152f51" />
      <path
        d="M83 31v6m12-3h64m-6-6 6 6-6 6m-52-12-6 6 6 6"
        stroke="#ff958b"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </svg>
  )
}
