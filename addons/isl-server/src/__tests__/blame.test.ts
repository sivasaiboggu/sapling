/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type {CommitInfo} from 'isl/src/types';
import type {RepositoryContext} from '../serverTypes';

import {mockLogger} from 'shared/testUtils';
import {Repository} from '../Repository';

describe('Repository.blame', () => {
  const repoRoot = '/repo';
  const ctx = {cwd: repoRoot, logger: mockLogger} as unknown as RepositoryContext;
  const runCommand = jest.fn();
  const lookupCommits = jest.fn();
  const repo = {
    info: {repoRoot},
    runCommand,
    lookupCommits,
  } as unknown as Repository;

  beforeEach(() => {
    jest.clearAllMocks();
    runCommand.mockResolvedValue({stdout: '[]'});
  });

  it.each([
    ['file.ts', '.'],
    ['src/[literal] space.ts', 'src'],
  ])(
    'requests only the literal file %s and returns empty blame when absent',
    async (file, parent) => {
      const result = await Repository.prototype.blame.call(repo, ctx, `${repoRoot}/${file}`, 'H0');

      expect(runCommand).toHaveBeenCalledTimes(1);
      expect(runCommand).toHaveBeenCalledWith(
        [
          'blame',
          `rootfilesin:${parent}`,
          '--include',
          `path:${file}`,
          '-Tjson',
          '--change',
          '--date',
          '--rev',
          'H0',
        ],
        'BlameCommand',
        ctx,
        undefined,
        0,
      );
      expect(result).toEqual([]);
      expect(lookupCommits).not.toHaveBeenCalled();
    },
  );

  it('preserves each line and its commit attribution', async () => {
    const firstCommit: CommitInfo = {
      title: 'First change',
      hash: 'H1',
      parents: [],
      grandparents: [],
      phase: 'public',
      isDot: false,
      author: 'First author',
      date: new Date('2020-01-01'),
      description: 'First change',
      bookmarks: [],
      remoteBookmarks: [],
      filePathsSample: ['src/file.ts'],
      totalFileCount: 1,
      maxCommonPathPrefix: 'src/',
    };
    const secondCommit: CommitInfo = {...firstCommit, title: 'Second change', hash: 'H2'};
    runCommand.mockResolvedValue({
      stdout: JSON.stringify([
        {
          lines: [
            {line: 'first\n', node: 'H1'},
            {line: 'second\n', node: 'H2'},
            {line: 'third', node: 'H1'},
          ],
        },
      ]),
    });
    lookupCommits.mockResolvedValue(
      new Map([
        ['H1', firstCommit],
        ['H2', secondCommit],
      ]),
    );

    const result = await Repository.prototype.blame.call(
      repo,
      ctx,
      `${repoRoot}/src/file.ts`,
      'H0',
    );

    expect(result).toEqual([
      ['first\n', firstCommit],
      ['second\n', secondCommit],
      ['third', firstCommit],
    ]);
    expect(lookupCommits).toHaveBeenCalledTimes(1);
    expect(lookupCommits).toHaveBeenCalledWith(ctx, ['H1', 'H2']);
  });

  it('uses the dates reported by blame without changing cached commit dates', async () => {
    const recentDate = new Date('2026-11-24T11:48:00Z');
    const originalDate = new Date('2024-07-06T20:15:00Z');
    const epochDate = new Date(0);
    const commit = {hash: 'H1', date: recentDate} as CommitInfo;
    const epochCommit = {hash: 'H2', date: recentDate} as CommitInfo;
    const commits = new Map([
      ['H1', commit],
      ['H2', epochCommit],
    ]);
    const annotation = [originalDate.getTime() / 1000, -19800];
    runCommand.mockResolvedValue({
      stdout: JSON.stringify([
        {
          lines: [
            {line: 'first\n', node: 'H1', date: annotation},
            {line: 'second\n', node: 'H1', date: annotation},
            {line: 'epoch', node: 'H2', date: [0, 0]},
          ],
        },
      ]),
    });
    lookupCommits.mockResolvedValue(commits);

    const result = await Repository.prototype.blame.call(repo, ctx, `${repoRoot}/file.ts`, 'H0');

    expect(result).toEqual([
      ['first\n', {...commit, date: originalDate}],
      ['second\n', {...commit, date: originalDate}],
      ['epoch', {...epochCommit, date: epochDate}],
    ]);
    expect(result[0][1]).toBe(result[1][1]);
    expect(commits.get('H1')).toBe(commit);
    expect(commit.date).toBe(recentDate);
  });

  it('propagates command failures without looking up commits', async () => {
    const error = new Error('Cannot read repository');
    runCommand.mockRejectedValue(error);

    await expect(
      Repository.prototype.blame.call(repo, ctx, `${repoRoot}/src/file.ts`, 'H0'),
    ).rejects.toBe(error);
    expect(lookupCommits).not.toHaveBeenCalled();
  });
});
