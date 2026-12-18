/**
 * The counts at the corner of Projects' places on the rail (D-437): My work's open items and the items with no project, from
 * the Overview's one read (the request the sidebar's health marks and the Overview share). Mounted by the rail only while
 * Projects' places are open, in a chunk of its own.
 */
import { useEffect } from 'react';
import type { RailCountSource } from '../../modules/manifest';
import { useProjectOverview } from './overview-query';

const ProjectsRailCounts: RailCountSource = ({ onCounts }) => {
  const overview = useProjectOverview();
  // None while it loads or when the read failed, never a stale number (MW4).
  const myWork = overview.isError ? undefined : overview.data?.myOpenCount;
  const noProject = overview.isError ? undefined : overview.data?.noProjectCount;
  useEffect(() => {
    onCounts({ myWork, noProject });
  }, [myWork, noProject, onCounts]);
  return null;
};

export default ProjectsRailCounts;
