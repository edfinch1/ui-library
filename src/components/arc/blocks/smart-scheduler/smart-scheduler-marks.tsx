/**
 * Brand marks for the smart scheduler. Google Calendar and Google Meet are Simple Icons (CC0) paths with their brand fills;
 * the Outlook mark is drawn to the published app icon. Brand marks are sample content, never implied endorsements.
 */
import type { SVGProps } from "react";

type MarkProps = SVGProps<SVGSVGElement> & { title?: string };

/** Google Calendar · color · Simple Icons (CC0) */
export function GoogleCalendarMark({ title = "Google Calendar", ...props }: MarkProps) {
  return <svg viewBox="0 0 24 24" role="img" aria-label={title} {...props}>
    <path fill="#4285F4" d="M18.316 5.684H24v12.632h-5.684V5.684zM5.684 24h12.632v-5.684H5.684V24zM18.316 5.684V0H1.895A1.894 1.894 0 0 0 0 1.895v16.421h5.684V5.684h12.632zm-7.207 6.25v-.065c.272-.144.5-.349.687-.617s.279-.595.279-.982c0-.379-.099-.72-.3-1.025a2.05 2.05 0 0 0-.832-.714 2.703 2.703 0 0 0-1.197-.257c-.6 0-1.094.156-1.481.467-.386.311-.65.671-.793 1.078l1.085.452c.086-.249.224-.461.413-.633.189-.172.445-.257.767-.257.33 0 .602.088.816.264a.86.86 0 0 1 .322.703c0 .33-.12.589-.36.778-.24.19-.535.284-.886.284h-.567v1.085h.633c.407 0 .748.109 1.02.327.272.218.407.499.407.843 0 .336-.129.614-.387.832s-.565.327-.924.327c-.351 0-.651-.103-.897-.311-.248-.208-.422-.502-.521-.881l-1.096.452c.178.616.505 1.082.977 1.401.472.319.984.478 1.538.477a2.84 2.84 0 0 0 1.293-.291c.382-.193.684-.458.902-.794.218-.336.327-.72.327-1.149 0-.429-.115-.797-.344-1.105a2.067 2.067 0 0 0-.881-.689zm2.093-1.931l.602.913L15 10.045v5.744h1.187V8.446h-.827l-2.158 1.557zM22.105 0h-3.289v5.184H24V1.895A1.894 1.894 0 0 0 22.105 0zm-3.289 23.5l4.684-4.684h-4.684V23.5zM0 22.105C0 23.152.848 24 1.895 24h3.289v-5.184H0v3.289z" />
  </svg>;
}

/** Microsoft Outlook · color · drawn to the app icon: the blue envelope behind, the dark tile with the white O in front */
export function OutlookMark({ title = "Microsoft Outlook", ...props }: MarkProps) {
  return <svg viewBox="0 0 24 24" role="img" aria-label={title} {...props}>
    <rect x="7.5" y="3" width="16" height="18" rx="2" fill="#0078D4" />
    <path fill="#28A8EA" d="M7.5 10.6 15.5 15.4l8-4.8V19a2 2 0 0 1-2 2h-12a2 2 0 0 1-2-2z" />
    <path fill="#50D9FF" d="M15.5 3h6a2 2 0 0 1 2 2v3.4h-8z" opacity=".55" />
    <rect x="0.5" y="6" width="12.5" height="12" rx="2" fill="#0A5CB0" />
    <ellipse cx="6.75" cy="12" rx="2.75" ry="3.3" fill="none" stroke="#fff" strokeWidth="1.8" />
  </svg>;
}

/** Google Meet · color · Simple Icons path split into its six brand pieces */
export function GoogleMeetMark({ title = "Google Meet", ...props }: MarkProps) {
  return <svg viewBox="0 0 24 24" role="img" aria-label={title} {...props}>
    <path fill="#EA4335" d="M5.53 2.13 0 7.75h5.53z" />
    <path fill="#FFBA00" d="M5.928 2.13v5.62h7.608v3.65l5.47-4.45c-.014-1.22.031-2.25-.025-3.46-.148-1.09-1.287-1.47-2.236-1.36z" />
    <path fill="#00832D" d="M23.1 4.32c-.802.295-1.358.995-2.047 1.49-2.506 2.05-4.982 4.120-7.468 6.190 3.025 2.59 6.04 5.18 9.065 7.76 1.218.671 1.428-.814 1.328-1.64v-13a.828.828 0 0 0-.877-.825z" />
    <path fill="#2684FC" d="M.038 8.15v7.7h5.53v-7.7z" />
    <path fill="#00AC47" d="M13.615 16.25H6.008v5.62c3.864-.006 7.737.011 11.58-.009 1.020-.07 1.618-1.12 1.468-2.07v-2.51l-5.470-4.680v3.650z" />
    <path fill="#0066DA" d="M.038 16.25c.02 1.44-.041 2.88.033 4.31.162.948 1.158 1.43 2.047 1.31h3.464v-5.62z" />
  </svg>;
}
