import type { Metadata } from "next";
import ReadingCheckFlow from "@/components/reading/ReadingCheckFlow";
import { StudentSessionProvider } from "@/lib/student-session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Reading check · Live session · IAC Skills Course",
  robots: { index: false, follow: false },
};

/**
 * The open reading check (reading pace and absorption): anyone can do it from this link, signed in or not.
 * The visitor gives an email first and the result is saved for the coach (Tools > Live-session attempts).
 */
export default function LiveReadingCheckPage() {
  return (
    <StudentSessionProvider>
      <main className="rd-live">
        <ReadingCheckFlow live />
      </main>
    </StudentSessionProvider>
  );
}
