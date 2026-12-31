import { withAuth } from '../../_lib/auth.js';
import { convertTasks, convertDays } from '@/lib/questImport.js';

// First visit to Quest: copy this person's classic Day Lab entries into quest_docs.
// Classic tables are only read. Anything already in Quest is left as it is.
async function all(q) {
  const out = [];
  for (let i = 0; ; i += 1000) {
    const { data, error } = await q().range(i, i + 999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) return out;
  }
}

export const POST = withAuth(async (req, { supabase, user }) => {
  const { data: done, error } = await supabase.from('quest_docs').select('id').eq('user_id', user.id).eq('kind', 'meta').eq('id', 'import').maybeSingle();
  if (error) throw error;
  if (done) return Response.json({ ok: true, already: true });

  const own = (t, c) => () => supabase.from(t).select(c).eq('user_id', user.id);
  const [tasks, comps, journal, meals, workouts, habits] = await Promise.all([
    all(() => own('tasks', 'id,date,text,html,done,completed_at,project_tags,recurrence')().is('deleted_at', null).order('date').order('id')),
    all(() => own('habit_completions', 'id,habit_id,date')().order('date').order('id')),
    all(() => own('journal_blocks', 'id,date,content,position')().order('date').order('position').order('id')),
    all(() => own('meal_items', 'id,date,content,ai_protein,ai_calories,position')().order('date').order('position').order('id')),
    all(() => own('workouts', 'id,date,source,type,title,duration_min,distance_m,calories')().order('date').order('id')),
    all(() => own('quest_docs', 'id,data')().eq('kind', 'habits').order('id')),
  ]);
  const docs = [...convertTasks(tasks, comps, habits.map(h => h.data?.name || '')), ...convertDays({ journal, meals, workouts })]
    .map(d => ({ ...d, user_id: user.id }));
  for (let i = 0; i < docs.length; i += 200) {
    const { error: e } = await supabase.from('quest_docs').upsert(docs.slice(i, i + 200), { onConflict: 'user_id,kind,id', ignoreDuplicates: true });
    if (e) throw e;
  }
  const { error: e } = await supabase.from('quest_docs').upsert({ user_id: user.id, kind: 'meta', id: 'import', data: { at: new Date().toISOString(), docs: docs.length } }, { onConflict: 'user_id,kind,id' });
  if (e) throw e;
  return Response.json({ ok: true, docs: docs.length });
});
