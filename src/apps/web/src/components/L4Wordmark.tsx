import type { SVGProps } from "react";

export function L4Wordmark({
  compact = false,
  monochrome = false,
  ...props
}: SVGProps<SVGSVGElement> & { compact?: boolean; monochrome?: boolean }) {
  return (
    <svg
      {...props}
      viewBox={compact ? "0 -1 62 46" : "0 -1 229 46"}
      fill="currentColor"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        className={monochrome ? undefined : "text-diy"}
        d="M0 0H10V35H28L21.5 44H0Z M33 0H45L29 21.5H44V12H55V21.5H62V30.5H55V44H44V30.5H17V21.5Z"
      />
      {compact ? null : (
        <path
          fillRule="evenodd"
          d="M116 14H108C107 9 103 6.5 98 6.5C90 6.5 86 12 86 22S90 37.5 98 37.5C104 37.5 107 34.5 108 30H116C114.5 39 108 44.5 98 44.5C85 44.5 78 36 78 22S85 -0.5 98 -0.5C108 -0.5 114.5 5 116 14Z M136 10C146 10 152 17 152 27.25S146 44.5 136 44.5 120 37.5 120 27.25 126 10 136 10Z M136 16.5C130.5 16.5 128 21 128 27.25S130.5 38 136 38 144 33.5 144 27.25 141.5 16.5 136 16.5Z M179.5 0H187V44H180V39C178 42.5 174.5 44.5 170 44.5C161.5 44.5 156 38 156 27.25S161.5 10 170 10C174.5 10 178 12.5 179.5 15.5Z M172 16.5C166.5 16.5 164 21 164 27.25S166.5 38 172 38 180 33.5 180 27.25 177.5 16.5 172 16.5Z M224 29.5H201C201.5 35 204.5 38.5 209.5 38.5C213.5 38.5 216 37 217 34H224C222.5 40.5 217 44.5 209.5 44.5C199 44.5 193 38 193 27.5C193 17 199.5 10 209 10C219 10 224 17 224 27Z M201 24H216.5C216 19 213.5 16 209 16C204.5 16 201.5 19 201 24Z"
        />
      )}
    </svg>
  );
}
