import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  AdminMasterDetail,
  AdminListPane,
  AdminDetailPane,
  AdminObjectList,
  AdminObjectListItem,
  AdminButton,
} from '@components/AdminLayout';
import MarkAudiencePage from './MarkAudiencePage.jsx';
import MarkBeliefPage from './MarkBeliefPage.jsx';
import MarkPromptPage from './MarkPromptPage.jsx';
import MarkAnalysisPage from './MarkAnalysisPage.jsx';

/** MARK's navigation shell. Other sections will be added as they are built. */
export default function AdminMarkPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const [handoff, setHandoff] = useState(() => location.state?.markSelection
    ? { selection: location.state.markSelection, exportMode: 'full' } : null);
  const [section, setSection] = useState(location.state?.articleHandoff || location.state?.section === 'analysis' ? 'analysis' : 'audiences');
  useEffect(() => {
    if (!location.state?.articleHandoff) return;
    setHandoff(location.state.articleHandoff);
    setSection('analysis');
    navigate('/admin/mark', { replace: true, state: { section: 'analysis' } });
  }, [location.state, navigate]);
  // Imported AI copy belongs to the MARK workspace, not a disposable tab view.
  const [analysisDraft, setAnalysisDraft] = useState(null);
  const promptCopyRef = useRef(null);
  const promptSaveRef = useRef(null);
  const [promptCanSave, setPromptCanSave] = useState(false);
  const analysisSaveRef = useRef(null);
  const [newAudienceRequest, setNewAudienceRequest] = useState(0);
  const [newBeliefRequest, setNewBeliefRequest] = useState(0);

  return (
    <AdminMasterDetail
      storageKey="admin-mark-navigation-width"
      defaultListWidth={225}
      minListWidth={175}
      maxListWidth={320}
      selectedId={section}
      list={
        <AdminListPane title="MARK">
          <AdminObjectList ariaLabel="MARK sections">
            <AdminObjectListItem
              id="audiences"
              title="Audiences"
              selected={section === 'audiences'}
              onSelect={() => setSection('audiences')}
            />
           <AdminObjectListItem
              id="beliefs"
              title="Common Beliefs"
              selected={section === 'beliefs'}
              onSelect={() => setSection('beliefs')}
            />
                        <AdminObjectListItem
              id="prompts"
              title="AI Prompts"
              selected={section === 'prompts'}
              onSelect={() => setSection('prompts')}
            />

            <AdminObjectListItem
              id="analysis"
              title="AI Analysis"
              selected={section === 'analysis'}
              onSelect={() => setSection('analysis')}
            />

          </AdminObjectList>
        </AdminListPane>
      }
      detail={
        <AdminDetailPane
          title={section === 'audiences' ? 'Audiences' : section === 'beliefs' ? 'Common Beliefs' : section === 'analysis' ? 'AI Analysis' : 'AI Prompts'}
          ariaLabel={section === 'audiences' ? 'MARK audiences' : section === 'beliefs' ? 'MARK common beliefs' : section === 'analysis' ? 'MARK AI analysis' : 'MARK AI prompts'}
          actions={section === 'audiences' ? (
            <AdminButton type="button" onClick={() => setNewAudienceRequest(n => n + 1)}>New</AdminButton>
          ) : section === 'beliefs' ? (
            <AdminButton type="button" onClick={() => setNewBeliefRequest(n => n + 1)}>New</AdminButton>
          ) : section === 'analysis' ? (
            <AdminButton type="button" disabled={!analysisDraft} onClick={() => analysisSaveRef.current?.()}>SAVE</AdminButton>
          ) : section === 'prompts' ? (
            <>
              <AdminButton type="button" onClick={() => promptCopyRef.current?.()}>Copy</AdminButton>
              <AdminButton type="button" disabled={!promptCanSave} onClick={() => promptSaveRef.current?.()}>Save</AdminButton>
            </>
          ) : null}
        >
          {section === 'audiences' && <MarkAudiencePage newAudienceRequest={newAudienceRequest} />}
          {section === 'beliefs' && <MarkBeliefPage newBeliefRequest={newBeliefRequest} />}
          {section === 'prompts' && <MarkPromptPage copyPromptRef={promptCopyRef} savePromptRef={promptSaveRef} setPromptCanSave={setPromptCanSave} />}
          {/* Keep this mounted so asset selection, imported copy, and edits survive tab changes. */}
          <div style={{ display: section === 'analysis' ? 'block' : 'none' }}>
            <MarkAnalysisPage
              active={section === 'analysis'}
              handoff={handoff}
              draft={analysisDraft}
              setDraft={setAnalysisDraft}
              saveActionRef={analysisSaveRef}
            />
          </div>
        </AdminDetailPane>
      }
    />
  );
}
