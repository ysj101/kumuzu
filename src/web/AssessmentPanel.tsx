import { ASSESSMENT_LABEL, type Assessment } from "../domain/assessment.ts";

import "./assessment.css";

export const AssessmentPanel = ({
  assessments,
  heading = "達成状況",
}: {
  assessments: readonly Assessment[];
  heading?: string;
}) => (
  <section
    className="assessment"
    aria-label="要件ごとの達成状況"
    aria-live="polite"
    aria-atomic="true"
  >
    <h3 className="requirement-heading">{heading}</h3>
    <ul>
      {assessments.map((assessment) => (
        <li key={assessment.id} data-assessment-status={assessment.status}>
          <details>
            <summary>
              <span className="assessment-status">{ASSESSMENT_LABEL[assessment.status]}</span>
              <span className="assessment-title">{assessment.title}</span>
            </summary>
            <p>{assessment.reason}</p>
            {assessment.nextAction && (
              <p className="assessment-action">
                <strong>次の操作</strong>
                {assessment.nextAction}
              </p>
            )}
          </details>
        </li>
      ))}
    </ul>
  </section>
);
