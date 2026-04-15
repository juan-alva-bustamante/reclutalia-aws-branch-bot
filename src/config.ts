import "dotenv/config";

function required(key: string): string {
  const value = process.env[key];
  if (!value) throw new Error(`Missing required env var: ${key}`);
  return value;
}

export const config = {
  aws: {
    loginUrl: required("AWS_LOGIN_URL"),
    accountId: process.env.AWS_ACCOUNT_ID ?? "",
    username: required("AWS_USERNAME"),
    password: required("AWS_PASSWORD"),
  },
  roles: {
    manager:
      process.env.ROLE_MANAGER_URL ??
      "https://signin.aws.amazon.com/switchrole?roleName=devops/Manager&account=upax-reclutalia-dev",
  },
  branch: {
    name: process.env.BRANCH_NAME ?? "feature/dsi-2026",
    from: process.env.BRANCH_FROM ?? "dev",
  },
  region: process.env.AWS_REGION ?? "us-east-1",
  reposFile: process.env.REPOS_FILE ?? "src/data/repos.txt",
  completedFile: process.env.COMPLETED_FILE ?? "src/data/completed.txt",
  notFoundFile: process.env.NOT_FOUND_FILE ?? "src/data/not-found.txt",
  sessionFile: "aws_session.json",
  headless: process.env.HEADLESS === "true",
} as const;
