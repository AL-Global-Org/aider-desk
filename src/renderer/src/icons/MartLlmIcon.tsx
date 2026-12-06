type Props = {
  width?: number;
  height?: number;
  className?: string;
};

export const MartLlmIcon = ({ width = 64, height = 64, className }: Props) => (
  <div
    aria-label="MartLLM"
    className={`flex items-center justify-center rounded-md ${className || ''}`}
    style={{
      backgroundColor: '#DC2626',
      height: `${height}px`,
      width: `${width}px`,
    }}
  >
    <svg
      viewBox="6.3 6 22 22"
      width={width * 0.6}
      height={height * 0.6}
      fill="none"
      stroke="#FFFFFF"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      xmlns="http://www.w3.org/2000/svg"
    >
      <title>MartLLM</title>
      <path d="M9 16h4m0 0 5-5m-5 5 5 5m5-11a3 3 0 1 1 0 6 3 3 0 0 1 0-6Zm0 8a3 3 0 1 1 0 6 3 3 0 0 1 0-6Z" />
      <circle cx="10" cy="16" r="2.2" fill="#FFFFFF" stroke="none" />
    </svg>
  </div>
);
