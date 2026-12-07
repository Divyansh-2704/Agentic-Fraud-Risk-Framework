import { Card } from '../components/ui'

const ROWS: [string, string][] = [
  ['Fraud Ops / Governance / HR analyst', 'Work the alert, record precautionary steps, decide FP or Confirmed Fraud, create a case'],
  ['Fraud Ops Maker', 'Prepare and submit the case'],
  ['Fraud Ops Checker', 'Approve (then routing), Reject, Return'],
  ['FP&I Investigator', 'Return to Maker, Approve Advance Fee Scam, or investigate and submit'],
  ['FP&I Reviewer', 'Return, Approve and Close, Send to Approver'],
  ['FP&I Approver', 'Return, Approve'],
  ['HR / Governance', 'Investigate and close whistleblower cases'],
  ['Super user', 'Assign, re-open, disable a case, see everything, review employee activity'],
]

/** Appendix: the roles in the process and what each one does. */
export function WhoDoesWhat() {
  return (
    <>
      <div className="page-head"><div><div className="crumbs">Appendix</div><h1>Who does what</h1><p>The roles in the fraud process and the actions each one can take.</p></div></div>
      <Card title="Roles and responsibilities">
        <table className="tbl">
          <thead><tr><th>Role</th><th>Responsibility</th></tr></thead>
          <tbody>
            {ROWS.map(([r, d]) => <tr key={r}><td style={{ fontWeight: 600, width: '34%' }}>{r}</td><td>{d}</td></tr>)}
          </tbody>
        </table>
      </Card>
    </>
  )
}
