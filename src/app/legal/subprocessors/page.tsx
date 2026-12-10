import { company, SUBPROCESSORS } from "@/legal/company";
import { H1, P } from "@/legal/Prose";

export const metadata = { title: "Sub-processors — Tailor Waves" };

export default function SubprocessorsPage() {
  const c = company();
  return (
    <>
      <H1>Sub-processors</H1>
      <P>The companies that process business data for Tailor Waves. We announce changes here at least 30 days before they take effect.</P>
      <div className="card overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line text-[13px] text-muted">
            <tr>
              <th className="px-3 py-2 font-medium">Company</th>
              <th className="px-3 py-2 font-medium">What for</th>
              <th className="px-3 py-2 font-medium">Data</th>
              <th className="px-3 py-2 font-medium">Where</th>
            </tr>
          </thead>
          <tbody>
            {SUBPROCESSORS.map((s) => (
              <tr key={s.name} className="border-b border-line-soft align-top last:border-0">
                <td className="px-3 py-2 font-medium">{s.name}</td>
                <td className="px-3 py-2">
                  {s.purpose}
                  {s.when && <span className="block text-[13px] text-muted">{s.when}</span>}
                </td>
                <td className="px-3 py-2">{s.data}</td>
                <td className="px-3 py-2">{s.location}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <P>Questions: {c.privacyEmail}</P>
    </>
  );
}
