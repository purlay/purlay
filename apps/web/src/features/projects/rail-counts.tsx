/**
 * The counts at the corner of Projects' places on the rail (D-437, D-451): My work's open items and the items with no project,
 * from the Overview's one read (the request the sidebar's health marks and the Overview share), and Fikirler's ideas a decider
 * has not opened, from the ideas' summary, asked only by those who decide (D-450: a member's chip is none, a guest has no
 * place). Mounted by the rail only while Projects' places are open, in a chunk of its own.
 */
import { useEffect } from 'react';
import type { RailCountSource } from '../../modules/manifest';
import { useIdeaSummary } from './ideas/ideas-queries';
import { useDecidesIdeas } from './ideas/ideas-api';
import { useProjectOverview } from './overview-query';

const ProjectsRailCounts: RailCountSource = ({ onCounts }) => {
  const overview = useProjectOverview();
  const summary = useIdeaSummary(useDecidesIdeas());
  // None while it loads or when the read failed, never a stale number (MW4).
  const myWork = overview.isError ? undefined : overview.data?.myOpenCount;
  const noProject = overview.isError ? undefined : overview.data?.noProjectCount;
  const ideas = summary.isError ? undefined : summary.data?.unseen;
  useEffect(() => {
    onCounts({ myWork, noProject, ideas });
  }, [myWork, noProject, ideas, onCounts]);
  return null;
};

export default ProjectsRailCounts;
