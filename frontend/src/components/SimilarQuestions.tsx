import Markdown from 'react-markdown'
import type { SimilarQuestion } from '../types/api'

type SimilarQuestionsProps = {
  questions: SimilarQuestion[]
}

function formatQuestionType(questionType: string | null): string {
  if (!questionType) return 'Unknown type'
  return questionType
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}

function formatStructuredQuestion(text: string): string {
  if (!text) return ''
  // Put sub-questions like (a), (b), (i), (ii), (1), (2) on clean separate lines
  return text
    .replace(/\s+(\([a-h]\)|\([ivx]+\)|\(\d+\))/gi, '\n\n$1')
    .trim()
}

export function SimilarQuestions({ questions }: SimilarQuestionsProps) {
  if (questions.length === 0) return null

  return (
    <section className="similar-questions" aria-labelledby="similar-questions-title">
      <h2 id="similar-questions-title">Similar Questions</h2>
      <div className="similar-question-list">
        {questions.map((item, index) => (
          <article className="similar-question" key={`${item.year}-${item.question_number}-${index}`}>
            <div className="similar-question-label">Question {index + 1}</div>
            <div className="similar-question-meta">
              <strong>{item.year ?? 'Unknown year'}</strong>
              {item.question_number !== null && <span>Q{item.question_number}</span>}
              <span>{formatQuestionType(item.question_type)}</span>
            </div>
            <div className="similar-question-text">
              <Markdown>{formatStructuredQuestion(item.question)}</Markdown>
            </div>
          </article>
        ))}
      </div>
    </section>
  )
}
