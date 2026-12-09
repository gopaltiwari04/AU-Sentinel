import type { Metadata } from "next";
import "./styles.css";
export const metadata: Metadata = {
  title: "AU Sentinel | Investigation workspace",
  description: "Explainable financial crime network intelligence",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
