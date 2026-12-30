import type { Metadata } from "next";
import { About } from "@/components/about";

export const metadata: Metadata = { title: "Privacy", description: "What stays in your browser, what is sent when you ask a question, and what is counted." };

export default function Page() {
  return (
    <div className="page">
      <h1>Privacy</h1>
      <section>
        <h2>Your file</h2>
        <p>Your browser reads the file and does all the calculations. The file is not uploaded and not saved. It stays in memory while you use the app. When you close or reload the page, it is gone.</p>
      </section>
      <section>
        <h2>When you ask a question</h2>
        <p>Your question and the totals on the page are sent to our server, and from there to an AI service that writes the answer. The totals are the names of up to 20 channels, their credit with each method, the number of sales, people and contacts, the revenue, the warnings on the page, and the filters you set. A filter can contain a channel name, a path or dates. Rows, people, campaigns and sale numbers are not sent. You can see the exact data under “See what is sent” before you ask.</p>
        <p>This app does not store questions or answers. The AI service is Groq (USA) or, when its free plan is full, OpenRouter (USA), which passes the text on to the company that runs the model. Its own rules decide what it keeps.</p>
        <p>Channel names come from your file. If you match a column with personal data as the channel, those names would be sent, so check them first. Email addresses in that column are removed.</p>
      </section>
      <section>
        <h2>Counting requests</h2>
        <p>Questions are limited per visitor and day. To count them, the server turns your IP address into a code that changes every day and stores that code with a number. The address itself is not stored. The entry is marked for deletion one day after the day ends.</p>
      </section>
      <section>
        <h2>In your browser</h2>
        <p>No cookies and no tracking. If you switch between light and dark, that one choice is saved in your browser. The hosting service may keep technical logs of page requests.</p>
      </section>
      <section>
        <h2>Contact</h2>
        <p>Jayanth Balaji Uppu, <a href="mailto:j.uppu@yahoo.com">j.uppu@yahoo.com</a></p>
      </section>
      <About />
    </div>
  );
}
