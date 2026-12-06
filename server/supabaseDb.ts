import { createClient, SupabaseClient, PostgrestError } from '@supabase/supabase-js';

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseKey) {
  throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set');
}

export const supabase: SupabaseClient = createClient(supabaseUrl, supabaseKey, {
  auth: { persistSession: false },
  db: { schema: 'public' },
});

export interface QueryResult {
  data: any[] | null;
  error: PostgrestError | null;
  count: number | null;
}

export interface SingleResult {
  data: any | null;
  error: PostgrestError | null;
}

export async function query<T = any>(
  table: string,
  options: {
    select?: string;
    filters?: Record<string, any>;
    order?: { column: string; ascending?: boolean }[];
    limit?: number;
    offset?: number;
  } = {}
): Promise<QueryResult> {
  let query = supabase.from(table).select(options.select || '*', { count: 'exact' });

  if (options.filters) {
    for (const [key, value] of Object.entries(options.filters)) {
      if (Array.isArray(value)) {
        query = query.in(key, value);
      } else if (key.endsWith('_gt')) {
        query = query.gt(key.replace('_gt', ''), value);
      } else if (key.endsWith('_gte')) {
        query = query.gte(key.replace('_gte', ''), value);
      } else if (key.endsWith('_lt')) {
        query = query.lt(key.replace('_lt', ''), value);
      } else if (key.endsWith('_lte')) {
        query = query.lte(key.replace('_lte', ''), value);
      } else if (key.endsWith('_neq')) {
        query = query.neq(key.replace('_neq', ''), value);
      } else if (key.endsWith('_like')) {
        query = query.ilike(key.replace('_like', ''), value);
      } else if (key.endsWith('_is')) {
        query = query.is(key.replace('_is', ''), value);
      } else {
        query = query.eq(key, value);
      }
    }
  }

  if (options.order) {
    for (const { column, ascending = true } of options.order) {
      query = query.order(column, { ascending });
    }
  }

  if (options.limit) {
    query = query.limit(options.limit);
  }

  if (options.offset) {
    query = query.range(options.offset, options.offset + (options.limit || 1000) - 1);
  }

  const { data, error, count } = await query;
  return { data: data as T[] | null, error, count };
}

export async function querySingle<T = any>(
  table: string,
  options: {
    select?: string;
    filters?: Record<string, any>;
  } = {}
): Promise<SingleResult> {
  let query = supabase.from(table).select(options.select || '*');

  if (options.filters) {
    for (const [key, value] of Object.entries(options.filters)) {
      if (Array.isArray(value)) {
        query = query.in(key, value);
      } else {
        query = query.eq(key, value);
      }
    }
  }

  const { data, error } = await query.single();
  return { data: data as T | null, error };
}

export async function insert<T = any>(
  table: string,
  data: Record<string, any> | Record<string, any>[],
  options: { returning?: string } = {}
): Promise<{ data: T[] | null; error: PostgrestError | null }> {
  const { data: result, error } = await supabase
    .from(table)
    .insert(data, { returning: options.returning || 'representation' });
  return { data: result as T[] | null, error };
}

export async function update<T = any>(
  table: string,
  data: Record<string, any>,
  filters: Record<string, any>,
  options: { returning?: string } = {}
): Promise<{ data: T[] | null; error: PostgrestError | null }> {
  let query = supabase.from(table).update(data, { returning: options.returning || 'representation' });

  for (const [key, value] of Object.entries(filters)) {
    query = query.eq(key, value);
  }

  const { data: result, error } = await query;
  return { data: result as T[] | null, error };
}

export async function remove(
  table: string,
  filters: Record<string, any>
): Promise<{ data: any[] | null; error: PostgrestError | null }> {
  let query = supabase.from(table).delete();

  for (const [key, value] of Object.entries(filters)) {
    query = query.eq(key, value);
  }

  const { data: result, error } = await query;
  return { data: result, error };
}

export async function rpc<T = any>(
  functionName: string,
  params: Record<string, any> = {}
): Promise<{ data: T | null; error: PostgrestError | null }> {
  const { data, error } = await supabase.rpc(functionName, params);
  return { data: data as T | null, error };
}

export function getSupabaseClient(): SupabaseClient {
  return supabase;
}

export async function transaction<T>(
  callback: (client: SupabaseClient) => Promise<T>
): Promise<T> {
  return await callback(supabase);
}