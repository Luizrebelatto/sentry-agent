import type { GitHubAccount } from "../github/client.js";
import { ask } from "../ui/ask.js";
import { renderRepos } from "../ui/render.js";

const SHOWN = 15;

// Returns the repository as owner/repo, or null when the user picks none.
export async function chooseRepo(
  account: GitHubAccount,
  preferred: string | undefined,
  askUser: (question: string) => Promise<string> = ask,
): Promise<string | null> {
  const repos = await account.listRepos();
  let matches = repos;

  while (true) {
    const shown = matches.slice(0, SHOWN);
    console.log(renderRepos(shown, matches.length - shown.length));
    const empty = preferred ? `Enter for ${preferred}` : "Enter to quit";
    const answer = await askUser(`Which repository has the bug? (number, part of the name, owner/repo, ${empty}) `);

    if (!answer) return preferred ?? null;
    // Repositories of organizations are not in the list, so any full name is accepted.
    if (/^[\w.-]+\/[\w.-]+$/.test(answer)) return answer;
    if (/^\d+$/.test(answer) && shown[Number(answer) - 1]) return shown[Number(answer) - 1].name;

    const found = repos.filter((repo) => repo.name.split("/")[1].toLowerCase().includes(answer.toLowerCase()));
    if (found.length === 0) console.log(`No repository matches "${answer}".`);
    matches = found.length > 0 ? found : repos;
  }
}
