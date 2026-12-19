import { ASSESSMENT_LABEL, type Assessment } from "../domain/assessment.ts";

export const AssessmentPanel = ({ assessments }: { assessments: readonly Assessment[] }) => (
  <section aria-label="要件ごとの達成状況" aria-live="polite" aria-atomic="true">
    <h3>要件ごとの達成状況</h3>
    <ul>
      {assessments.map((assessment) => (
        <li key={assessment.id} data-assessment-status={assessment.status}>
          <strong>
            {assessment.title}：{ASSESSMENT_LABEL[assessment.status]}
          </strong>
          <p>{assessment.reason}</p>
          {assessment.nextAction && <p>次の操作：{assessment.nextAction}</p>}
        </li>
      ))}
    </ul>
  </section>
);
