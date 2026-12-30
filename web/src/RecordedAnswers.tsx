import data from "../../src/attribution_lab/recorded_answers.json";
import evaluation from "../../evals/results/agent_eval.json";

export function RecordedAnswers() {
  const { questions, correct, wrong, no_answer: none } = evaluation.summary;
  return (
    <section>
      <h2>Ask an analyst</h2>
      <p>
        The Python version has an agent that answers questions with read-only tools. Before an answer is shown, every
        number in it must be found in a tool result. In a test with {questions} questions, {correct} headlines were correct,{" "}
        {wrong} were wrong, and {none} question got no answer.
      </p>
      <p className="tag">Recorded on {data.date} with {data.model}. Not live. Synthetic data.</p>
      <div className="answers">
        {data.runs.map((run) => (
          <details key={run.question}>
            <summary>{run.question}</summary>
            {run.headline && <p className="headline">{run.headline.replaceAll("`", "")}</p>}
            <p>{run.text.replaceAll("`", "")}</p>
            <p className="small">
              {run.calls.length
                ? `Tools used: ${run.calls.map((c) => `${c.tool}(${Object.values(c.arguments).join(", ")})`).join(", ")}`
                : "No tool holds this information, so it did not answer."}
            </p>
          </details>
        ))}
      </div>
    </section>
  );
}
