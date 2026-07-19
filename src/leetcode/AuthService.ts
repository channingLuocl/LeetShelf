import * as vscode from "vscode";
import type { LeetCodeSite } from "../models";
import { LeetCodeClient, type LeetCodeCredentials } from "./LeetCodeClient";

export class AuthService {
  constructor(private readonly secrets: vscode.SecretStorage) {}

  async login(site: LeetCodeSite, session: string, csrf?: string): Promise<string> {
    const credentials = { session: session.trim(), csrf: csrf?.trim() || undefined };
    const username = await new LeetCodeClient(site, credentials).validateSession();
    await this.secrets.store(sessionKey(site), credentials.session);
    if (credentials.csrf) {
      await this.secrets.store(csrfKey(site), credentials.csrf);
    } else {
      await this.secrets.delete(csrfKey(site));
    }
    return username;
  }

  async getCredentials(site: LeetCodeSite): Promise<LeetCodeCredentials | undefined> {
    const session = await this.secrets.get(sessionKey(site));
    if (!session) {
      return undefined;
    }
    return { session, csrf: await this.secrets.get(csrfKey(site)) };
  }

  async logout(site: LeetCodeSite): Promise<void> {
    await Promise.all([
      this.secrets.delete(sessionKey(site)),
      this.secrets.delete(csrfKey(site)),
    ]);
  }
}

function sessionKey(site: LeetCodeSite): string {
  return `leetshelf.${site}.session`;
}

function csrfKey(site: LeetCodeSite): string {
  return `leetshelf.${site}.csrf`;
}
