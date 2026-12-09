import { ReactNode } from "react";
export function Badge({ children }: { children: ReactNode }) {
  return (
    <span
      className={"badge " + String(children).toLowerCase().replaceAll(" ", "-")}
    >
      {children}
    </span>
  );
}
export function Panel({
  title,
  icon: Icon,
  action,
  children,
  sub,
}: {
  title: string;
  icon: any;
  action?: ReactNode;
  children: ReactNode;
  sub?: string;
}) {
  return (
    <section className="panel">
      <div className="panelhead">
        <span className="panelicon">
          <Icon size={18} />
        </span>
        <div>
          <h2>{title}</h2>
          {sub && <small>{sub}</small>}
        </div>
        <div className="end">{action}</div>
      </div>
      {children}
    </section>
  );
}
