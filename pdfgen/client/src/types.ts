export type FieldType = 'text' | 'number' | 'date' | 'image' | 'list';

export interface Field {
  name: string;
  label: string;
  type: FieldType;
  required: boolean;
  columns: string[];
}

export interface TemplateSummary {
  id: number;
  name: string;
  description: string;
  is_system: boolean;
  page_format: string;
  orientation: string;
  updated_at: string;
  field_count: number;
  can_edit: boolean;
}

export interface Template {
  id: number;
  name: string;
  description: string;
  is_system: boolean;
  page_format: 'A4' | 'A5' | 'Letter';
  orientation: 'portrait' | 'landscape';
  margin_top: number;
  margin_right: number;
  margin_bottom: number;
  margin_left: number;
  page_numbers: boolean;
  content: string;
  fields: Field[];
  can_edit: boolean;
}

export interface User {
  id: number;
  email: string;
  name: string;
  role: 'user' | 'admin';
}

export type Values = Record<string, any>;

export const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  text: 'текст',
  number: 'число',
  date: 'дата',
  image: 'зображення',
  list: 'список',
};

export const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString('uk-UA', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
