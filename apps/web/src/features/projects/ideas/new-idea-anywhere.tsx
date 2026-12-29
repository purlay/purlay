/**
 * New idea from anywhere on a phone (D-450): the capture, opened by chat's header or the drawer's head over whatever screen is
 * open, which it leaves as it is once saved (design §11.5: a sheet opened from chat stays in chat). The saved idea is said by
 * the toast of the screen under it: the Projects toast on a Projects screen, which draws it, the shell's anywhere else, and
 * its Open goes to the idea.
 */
import { useRoute } from '../../../router/router-provider';
import { isModuleMatch, moduleOf } from '../../../router/routes';
import { ideaPath } from '../../../router/project-addresses';
import type { PhoneCreateDialog } from '../../../modules/manifest';
import { useToast } from '../../../ui/toast';
import { useWorkspace } from '../../shell/workspace';
import { projects } from '../manifest';
import { ACTION_TOAST_MS } from '../parts/work-toast';
import { IdeaCapture } from './idea-capture';
import type { SavedNotice } from './idea-form';

const NewIdeaAnywhere: PhoneCreateDialog = ({ onClose, returnFocus }) => {
  const { match, navigate } = useRoute();
  const { workspace } = useWorkspace();
  const toast = useToast();
  const onProjectsScreen = isModuleMatch(match) && moduleOf(match.name) === projects.id;
  return (
    <IdeaCapture
      onClose={onClose}
      returnFocus={returnFocus}
      onOpen={(idea) => {
        navigate(`/w/${workspace.slug}/${ideaPath(idea.id)}`);
      }}
      {...(onProjectsScreen
        ? {}
        : {
            announce: (notice: SavedNotice): void => {
              // Its Open waits as long as the Projects toast's does.
              toast.show({ ...notice, durationMs: ACTION_TOAST_MS });
            },
          })}
    />
  );
};

export default NewIdeaAnywhere;
