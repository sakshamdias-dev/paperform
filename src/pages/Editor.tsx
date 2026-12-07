import { lazy, Suspense, useState, useMemo, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import type { DragEndEvent } from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import ReactQuill from 'react-quill-new';
import 'react-quill-new/dist/quill.snow.css';
import ReactCrop, { type Crop, type PixelCrop } from 'react-image-crop';
import 'react-image-crop/dist/ReactCrop.css';
import { useShallow } from 'zustand/react/shallow';
import FullQuill from '../components/FullQuill';

const MathLiveDialog = lazy(() => import('../components/MathLiveDialog'));


async function getCroppedImg(image: HTMLImageElement, crop: PixelCrop): Promise<string> {
  const canvas = document.createElement('canvas');
  const scaleX = image.naturalWidth / image.width;
  const scaleY = image.naturalHeight / image.height;
  canvas.width = crop.width * scaleX;
  canvas.height = crop.height * scaleY;
  const ctx = canvas.getContext('2d');

  if (!ctx) {
    throw new Error('No 2d context');
  }

  ctx.drawImage(
    image,
    crop.x * scaleX,
    crop.y * scaleY,
    crop.width * scaleX,
    crop.height * scaleY,
    0,
    0,
    crop.width * scaleX,
    crop.height * scaleY
  );

  return new Promise((resolve) => {
    canvas.toBlob((blob) => {
      if (!blob) throw new Error('Canvas is empty');
      const reader = new FileReader();
      reader.readAsDataURL(blob);
      reader.onloadend = () => {
        resolve(reader.result as string);
      };
    }, 'image/jpeg');
  });
}


const BaseQuillImage = ReactQuill.Quill.import('formats/image') as any;
const QUILL_IMAGE_ATTRIBUTES = ['alt', 'height', 'width', 'style', 'data-x', 'data-y', 'data-align'];
class CustomQuillImage extends BaseQuillImage {
  static formats(domNode: HTMLElement) {
    return QUILL_IMAGE_ATTRIBUTES.reduce((formats: Record<string, string>, attribute) => {
      if (domNode.hasAttribute(attribute)) {
        formats[attribute] = domNode.getAttribute(attribute) || '';
      }
      return formats;
    }, {});
  }
  format(name: string, value: string) {
    if (QUILL_IMAGE_ATTRIBUTES.includes(name)) {
      if (value) {
        this.domNode.setAttribute(name, value);
      } else {
        this.domNode.removeAttribute(name);
      }
    } else {
      super.format(name, value);
    }
  }
}
ReactQuill.Quill.register(CustomQuillImage, true);

import { Rnd } from 'react-rnd';
import {
  Plus,
  Trash2,
  Copy,
  Move,
  GripVertical,
  ArrowLeft,
  Check,
  Pencil,
  Settings,
  X,
  ChevronUp,
  ChevronDown,
  ChevronRight,
  GitFork,
  Layers,
  Loader2,
  BookOpen,
  Printer,
  Eye,
} from 'lucide-react';
import { useStore } from '../store';
import { isGuestUser } from '../utils/guestWorkspace';
import SignInModal from '../components/SignInModal';
import type { PdfPreviewData, PdfPreviewSnapshot } from '../components/PdfPreviewModal';
import type {
  Question,
  PaperQuestion,
  QuestionType,
  PaperSection,
  Difficulty,
  SubQuestionNumberingStyle,
  VisibleHeaderFields,
  CognitiveLevel,
  QuestionMeta,
  PageBreakMode,
} from '../types';
import { COGNITIVE_LEVELS, DEFAULT_COGNITIVE_LEVEL } from '../types';
import React from 'react';
import type { ViewModalQuestion } from '../components/QuestionViewModal';

const PdfPreviewModal = lazy(() => import('../components/PdfPreviewModal'));
const QuestionBankSidebar = lazy(() => import('../components/QuestionBankSidebar'));
const QuestionViewModal = lazy(() => import('../components/QuestionViewModal'));
const SectionEditModal = lazy(() => import('../components/SectionEditModal'));
import { preprocessMathHtml, cleanImageHtml } from '../utils/mathjax';
import {
  computeLayoutParams,
  layoutPaperPages,
  clearPaginationPushes,
  A4_WIDTH_PX,
  A4_HEIGHT_PX,
  SHEET_GAP_PX,
  SHEET_STEP_PX,
  type PageMetrics,
} from '../utils/pageFit';

const HEADER_FIELD_CONFIG: { key: keyof VisibleHeaderFields; label: string }[] = [
  { key: 'examTitle', label: 'Exam Title' },
  { key: 'course', label: 'Course' },
  { key: 'subject', label: 'Subject' },
  { key: 'gradeClass', label: 'Class' },
  { key: 'date', label: 'Date' },
  { key: 'duration', label: 'Duration' },
  { key: 'totalMarks', label: 'Total Marks' },
];

function formatSubQuestionNumber(index: number, depth: number, style?: SubQuestionNumberingStyle): string {
  const lettersLower = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm', 'n', 'o', 'p', 'q', 'r', 's', 't', 'u', 'v', 'w', 'x', 'y', 'z'];
  const lettersUpper = lettersLower.map(l => l.toUpperCase());
  const romans = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii'];

  const num = index + 1;
  const lLow = lettersLower[index] || String(num);
  const lUp = lettersUpper[index] || String(num);
  const rom = romans[index] || String(num);

  if (depth === 0) {
    switch (style) {
      case 'roman_paren': return `(${rom})`;
      case 'numbers_paren': return `${num})`;
      case 'letters_dot': return `${lLow}.`;
      case 'roman_dot': return `${rom}.`;
      case 'numbers_paren_both': return `(${num})`;
      case 'letters_upper_dot': return `${lUp}.`;
      case 'letters_upper_paren': return `(${lUp})`;
      case 'letters_paren':
      default:
        return `(${lLow})`;
    }
  } else if (depth === 1) {
    switch (style) {
      case 'roman_paren': return `(${lLow})`;
      case 'letters_paren': return `(${rom})`;
      default: return `(${rom})`;
    }
  } else {
    return '•';
  }
}


function stripHtml(html: string): string {
  if (!html) return '';
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

function LazyNumberInput({ value, onChange, placeholder, className, min, fallback = 0 }: { value: number; onChange: (val: number) => void; placeholder?: string; className?: string; min?: number; fallback?: number }) {
  const [localValue, setLocalValue] = useState(value?.toString() || '');

  useEffect(() => {
    setLocalValue(value?.toString() || '');
  }, [value]);

  const handleCommit = () => {
    let num = parseInt(localValue);
    if (isNaN(num)) num = fallback;
    if (min !== undefined && num < min) num = min;
    setLocalValue(num.toString());
    onChange(num);
  };

  return (
    <input
      type="number"
      className={className}
      value={localValue}
      placeholder={placeholder}
      onChange={(e) => setLocalValue(e.target.value)}
      onBlur={handleCommit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.currentTarget.blur();
        }
      }}
      min={min}
    />
  );
}

/**
 * Reusable dropdown for Paper Settings academic setup fields (Course, Subject,
 * Class, Category, Chapter, Topic) with inline creation synced to the store.
 */
function AcademicSelectField({
  label,
  emptyLabel,
  value,
  options,
  onChange,
  onCreate,
  placeholder,
}: {
  label: string;
  emptyLabel: string;
  value: string;
  options: { id: string; name: string }[];
  onChange: (id: string) => void;
  onCreate?: (name: string) => Promise<string>;
  placeholder?: string;
}) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);

  const commitAdd = async () => {
    const trimmed = name.trim();
    if (!trimmed || !onCreate || saving) return;
    setSaving(true);
    try {
      const createdId = await onCreate(trimmed);
      if (createdId) onChange(createdId);
      setAdding(false);
      setName('');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="property-field" style={{ flex: 1, minWidth: 0 }}>
      <label className="property-label">{label}</label>
      {adding ? (
        <div style={{ display: 'flex', gap: 4 }}>
          <input
            type="text"
            className="property-input"
            style={{ fontSize: 12, padding: '6px 8px', minWidth: 0 }}
            autoFocus
            placeholder={placeholder || `New ${label.toLowerCase()}...`}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void commitAdd();
              } else if (e.key === 'Escape') {
                e.stopPropagation();
                setAdding(false);
                setName('');
              }
            }}
          />
          <button
            type="button"
            className="btn btn-primary"
            style={{ padding: '4px 8px', fontSize: 11, flexShrink: 0 }}
            disabled={saving || !name.trim()}
            onClick={() => void commitAdd()}
          >
            {saving ? '...' : 'Save'}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            style={{ padding: '4px 6px', fontSize: 11, flexShrink: 0 }}
            onClick={() => { setAdding(false); setName(''); }}
          >
            ✕
          </button>
        </div>
      ) : (
        <select
          className="property-input"
          value={value}
          onChange={(e) => {
            if (e.target.value === '__ADD_NEW__') {
              setAdding(true);
            } else {
              onChange(e.target.value);
            }
          }}
        >
          <option value="">{emptyLabel}</option>
          {options.map((opt) => (
            <option key={opt.id} value={opt.id}>{opt.name}</option>
          ))}
          {onCreate && <option value="__ADD_NEW__">+ Add New {label}...</option>}
        </select>
      )}
    </div>
  );
}

interface SubQuestionNode {
  pq: PaperQuestion;
  question: Question;
  children: SubQuestionNode[];
}

interface SortableQuestionActions {
  onSelect: (pqId: string) => void;
  onRemove: (pqId: string, qId: string) => void;
  onEdit: (pqId: string) => void;
  onCopy: (pqId: string) => void;
  onMoveUp: (pqId: string) => void;
  onMoveDown: (pqId: string) => void;
  onEditSection: (section: string) => void;
  onMoveSectionUp: (section: string) => void;
  onMoveSectionDown: (section: string) => void;
  onEditSubQuestion: (pqId: string) => void;
  onCopySubQuestion: (pqId: string) => void;
  onRemoveSubQuestion: (pqId: string, qId: string) => void;
  onMoveSubQuestionUp: (pqId: string) => void;
  onMoveSubQuestionDown: (pqId: string) => void;
}

interface SortableQuestionProps {
  paperQuestion: PaperQuestion;
  question: Question;
  isSelected: boolean;
  questionNumber: number;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  showSectionHeader?: string;
  sectionNumber?: number;
  sectionMarks?: number;
  sectionDescription?: string;
  canMoveSectionUp?: boolean;
  canMoveSectionDown?: boolean;
  subQuestions?: SubQuestionNode[];
  subQuestionNumberingStyle?: SubQuestionNumberingStyle;
  actionsRef: React.MutableRefObject<SortableQuestionActions>;
}

function getMcqLayout(options: string[]): string {
  if (options.length === 0) return 'vertical';

  let maxPlainLen = 0;
  for (const opt of options) {
    if (opt.includes('<img') || opt.includes('<table') || opt.includes('<ol') || opt.includes('<ul')) {
      return 'vertical q-options-wide';
    }
    const textOnly = stripHtml(opt).trim();
    if (textOnly.length > maxPlainLen) {
      maxPlainLen = textOnly.length;
    }
  }

  if (maxPlainLen > 60) return 'vertical q-options-wide';
  if (maxPlainLen > 32) return 'vertical q-options-eligible';

  return 'grid'; // Short options render in a clean 2x2 grid
}

const SortableQuestion = React.memo(function SortableQuestion({
  paperQuestion,
  question,
  isSelected,
  questionNumber,
  canMoveUp,
  canMoveDown,
  showSectionHeader,
  sectionDescription,
  canMoveSectionUp,
  canMoveSectionDown,
  subQuestions,
  subQuestionNumberingStyle,
  actionsRef,
}: SortableQuestionProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: paperQuestion.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  const mcqLayout = question.questionType === 'mcq' ? getMcqLayout(question.options || []) : 'vertical';
  const isTextType = question.questionType === 'text';

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`rendered-question-item ${isDragging ? 'dragging' : ''} ${isSelected ? 'selected' : ''}`}
      onClick={() => actionsRef.current.onSelect(paperQuestion.id)}
      data-question-id={question.id}
    >
      {/* Section Divider Header */}
      {showSectionHeader && (
        <div className="section-divider">
          <div className="section-divider-top">
            <span style={{ fontWeight: 700 }}>{showSectionHeader}</span>
            <div className="section-admin-actions">
              <button
                className="section-action-icon-btn"
                onClick={(e) => { e.stopPropagation(); actionsRef.current.onEditSection(showSectionHeader); }}
                title={`Edit Section ${showSectionHeader}`}
              >
                <Pencil size={13} />
              </button>
              <button
                className="section-action-icon-btn"
                onClick={(e) => { e.stopPropagation(); actionsRef.current.onMoveSectionUp(showSectionHeader); }}
                disabled={!canMoveSectionUp}
                title={`Move Section ${showSectionHeader} Up`}
              >
                <ChevronUp size={14} />
              </button>
              <button
                className="section-action-icon-btn"
                onClick={(e) => { e.stopPropagation(); actionsRef.current.onMoveSectionDown(showSectionHeader); }}
                disabled={!canMoveSectionDown}
                title={`Move Section ${showSectionHeader} Down`}
              >
                <ChevronDown size={14} />
              </button>
            </div>
          </div>
          {sectionDescription && (
            <div className="section-description-text" data-section-name={showSectionHeader} dangerouslySetInnerHTML={{ __html: preprocessMathHtml(sectionDescription) }} />
          )}
        </div>
      )}

      {/* Clean HTML - Question Content & Options with Inline Actions */}
      <div className="clean-question">
        <div className="q-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, position: 'relative' }}>
          <div className="q-drag-handle" {...attributes} {...listeners} title="Drag to reorder">
            <GripVertical size={14} />
          </div>
          <div style={{ display: 'flex', alignItems: 'flex-start', flex: 1, minWidth: 0 }}>
            {!isTextType && !/^(q\.?\s*\d+|question\s*\d+|\d+[\.\)])/i.test(stripHtml(question.content).trim()) && (
              <span className="q-number">
                {questionNumber}.
              </span>
            )}
            <div className="q-content-wrapper" style={{ flex: 1, minWidth: 0 }}>
              {paperQuestion.isOptional && (
                <div><span className="optional-badge">Optional</span></div>
              )}
              {isTextType ? (
                <div className="q-text q-text-passage" dangerouslySetInnerHTML={{ __html: preprocessMathHtml(question.content) }} />
              ) : (
                <div className="q-text" dangerouslySetInnerHTML={{ __html: preprocessMathHtml(question.content) }} />
              )}
              {question.questionType === 'mcq' && question.options && question.options.length > 0 && (
                <div className={`q-options q-options-${mcqLayout}`}>
                  {question.options.map((opt, i) => (
                    <div key={i} className="q-option" data-option-index={i}>
                      <span className="q-option-label">{String.fromCharCode(65 + i)}.</span>
                      <div className="q-option-body" dangerouslySetInnerHTML={{ __html: preprocessMathHtml(opt) }} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right side on the same level: Question Controls + Marks */}
          <div style={{ display: 'flex', alignItems: 'center', flexShrink: 0, marginLeft: 10, position: 'relative' }}>
            <div className="question-card-actions">
              <button
                className="q-action-icon-btn"
                onClick={(e) => { e.stopPropagation(); actionsRef.current.onMoveUp(paperQuestion.id); }}
                disabled={!canMoveUp}
                title="Move Question Up"
              >
                <ChevronUp size={14} />
              </button>
              <button
                className="q-action-icon-btn"
                onClick={(e) => { e.stopPropagation(); actionsRef.current.onMoveDown(paperQuestion.id); }}
                disabled={!canMoveDown}
                title="Move Question Down"
              >
                <ChevronDown size={14} />
              </button>
              <button
                className="q-action-icon-btn"
                onClick={(e) => { e.stopPropagation(); actionsRef.current.onEdit(paperQuestion.id); }}
                title="Edit Question"
              >
                <Pencil size={13} />
              </button>
              <button
                className="q-action-icon-btn"
                onClick={(e) => { e.stopPropagation(); actionsRef.current.onCopy(paperQuestion.id); }}
                title="Copy Question"
              >
                <Copy size={13} />
              </button>
              <button
                className="q-action-icon-btn danger"
                onClick={(e) => { e.stopPropagation(); actionsRef.current.onRemove(paperQuestion.id, paperQuestion.questionId); }}
                title="Delete Question"
              >
                <Trash2 size={13} />
              </button>
            </div>
            {isTextType ? (
              <span className="marks-inline no-print" style={{ opacity: 0.55, fontSize: '0.8em' }}>Passage</span>
            ) : (
              <span className="marks-inline">
                {paperQuestion.isOptional ? `(Opt - ${paperQuestion.marks}m)` : `${paperQuestion.marks}m`}
              </span>
            )}
          </div>
        </div>

        {/* Flattened sub-questions for proper right-alignment */}
        {subQuestions && subQuestions.length > 0 && (
          <div className="sub-questions">
            {subQuestions.map((sub, si) => {
              const renderSubQ = (node: SubQuestionNode, depth: number, idx: number, numSiblings: number): React.ReactNode => {
                const effectiveStyle = node.pq.subNumberingStyle || paperQuestion.subNumberingStyle || subQuestionNumberingStyle;
                const label = formatSubQuestionNumber(idx, depth, effectiveStyle);
                const subContentText = stripHtml(node.question.content).trim();
                const hasCustomNumber = /^(q\.?\s*\d+|question\s*\d+|\d+[\.\)]|\(\d+\)|[a-z][\.\)]|\([a-z]\)|\([ivx]+\)|[ivx]+[\.\)]|[•\-\*])/i.test(subContentText);

                const subMcqLayout = node.question.questionType === 'mcq' ? getMcqLayout(node.question.options || []) : 'vertical';
                const isSubText = node.question.questionType === 'text';

                const canMoveSubUp = idx > 0;
                const canMoveSubDown = idx < numSiblings - 1;

                return (
                  <React.Fragment key={node.pq.id}>
                    <div className="q-row" data-question-id={node.question.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, position: 'relative' }}>
                      <div style={{ display: 'flex', alignItems: 'flex-start', flex: 1, minWidth: 0, paddingLeft: 20 + depth * 18 }}>
                        {!isSubText && !hasCustomNumber && (
                          <span className="q-number" style={{ minWidth: 24 }}>{label}</span>
                        )}
                        <div className="q-content-wrapper" style={{ flex: 1, minWidth: 0 }}>
                          {node.pq.isOptional && (
                            <div><span className="optional-badge" style={{ fontSize: '10px' }}>Optional</span></div>
                          )}
                          <div className={isSubText ? 'q-text q-text-passage' : 'q-text'} dangerouslySetInnerHTML={{ __html: preprocessMathHtml(node.question.content) }} />
                          {node.question.questionType === 'mcq' && node.question.options && node.question.options.length > 0 && (
                            <div className={`q-options q-options-${subMcqLayout}`}>
                              {node.question.options.map((opt, oi) => (
                                <div key={oi} className="q-option" data-option-index={oi}>
                                  <span className="q-option-label">{String.fromCharCode(65 + oi)}.</span>
                                  <div className="q-option-body" dangerouslySetInnerHTML={{ __html: preprocessMathHtml(opt) }} />
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', flexShrink: 0, marginLeft: 10, position: 'relative' }}>
                        <div className="question-card-actions">
                          <button className="q-action-icon-btn" onClick={(e) => { e.stopPropagation(); actionsRef.current.onMoveSubQuestionUp(node.pq.id); }} disabled={!canMoveSubUp} title="Move Subquestion Up">
                            <ChevronUp size={14} />
                          </button>
                          <button className="q-action-icon-btn" onClick={(e) => { e.stopPropagation(); actionsRef.current.onMoveSubQuestionDown(node.pq.id); }} disabled={!canMoveSubDown} title="Move Subquestion Down">
                            <ChevronDown size={14} />
                          </button>
                          <button className="q-action-icon-btn" onClick={(e) => { e.stopPropagation(); actionsRef.current.onEditSubQuestion(node.pq.id); }} title="Edit Subquestion">
                            <Pencil size={13} />
                          </button>
                          <button className="q-action-icon-btn" onClick={(e) => { e.stopPropagation(); actionsRef.current.onCopySubQuestion(node.pq.id); }} title="Copy Subquestion">
                            <Copy size={13} />
                          </button>
                          <button className="q-action-icon-btn danger" onClick={(e) => { e.stopPropagation(); actionsRef.current.onRemoveSubQuestion(node.pq.id, node.question.id); }} title="Delete Subquestion">
                            <Trash2 size={13} />
                          </button>
                        </div>
                        {isSubText ? (
                          <span className="marks-inline no-print" style={{ opacity: 0.55, fontSize: '0.8em' }}>Passage</span>
                        ) : (
                          <span className="marks-inline">
                            {node.pq.isOptional ? `(Opt - ${node.pq.marks}m)` : `${node.pq.marks}m`}
                          </span>
                        )}
                      </div>
                    </div>
                    {node.children && node.children.length > 0 && node.children.map((child, ci) => renderSubQ(child, depth + 1, ci, node.children.length))}
                  </React.Fragment>
                );
              };
              return renderSubQ(sub, 0, si, subQuestions.length);
            })}
          </div>
        )}
      </div>
    </div>
  );
});

export default function Editor() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const {
    questionPapers,
    questions,
    paperQuestions,
    courses,
    subjects,
    classes,
    chapters,
    topics,
    categories,
    sharedQuestions,
    fetchQuestionPapers,
    fetchQuestionPaperById,
    fetchPaperQuestions,
    fetchQuestions,
    fetchSharedQuestions,
    fetchCourses,
    fetchSubjects,
    fetchClasses,
    fetchLookups,
    createCourse,
    createSubject,
    createClass,
    createChapter,
    createTopic,
    createCategory,
    removeQuestionFromPaper,
    reorderPaperQuestions,
    updateQuestionPaper,
    createAndAddQuestion,
    updateQuestion,
    updatePaperQuestion,
    importSharedQuestionToPaper,
    setCurrentPaper,
  } = useStore(useShallow((s) => ({
    questionPapers: s.questionPapers,
    questions: s.questions,
    paperQuestions: s.paperQuestions,
    courses: s.courses,
    subjects: s.subjects,
    classes: s.classes,
    chapters: s.chapters,
    topics: s.topics,
    categories: s.categories,
    sharedQuestions: s.sharedQuestions,
    fetchQuestionPapers: s.fetchQuestionPapers,
    fetchQuestionPaperById: s.fetchQuestionPaperById,
    fetchPaperQuestions: s.fetchPaperQuestions,
    fetchQuestions: s.fetchQuestions,
    fetchSharedQuestions: s.fetchSharedQuestions,
    fetchCourses: s.fetchCourses,
    fetchSubjects: s.fetchSubjects,
    fetchClasses: s.fetchClasses,
    fetchLookups: s.fetchLookups,
    createCourse: s.createCourse,
    createSubject: s.createSubject,
    createClass: s.createClass,
    createChapter: s.createChapter,
    createTopic: s.createTopic,
    createCategory: s.createCategory,
    removeQuestionFromPaper: s.removeQuestionFromPaper,
    reorderPaperQuestions: s.reorderPaperQuestions,
    updateQuestionPaper: s.updateQuestionPaper,
    createAndAddQuestion: s.createAndAddQuestion,
    updateQuestion: s.updateQuestion,
    updatePaperQuestion: s.updatePaperQuestion,
    importSharedQuestionToPaper: s.importSharedQuestionToPaper,
    setCurrentPaper: s.setCurrentPaper,
  })));

  const user = useStore((s) => s.user);

  const paper = questionPapers.find(qp => qp.id === id);
  const [selectedPQId, setSelectedPQId] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [showExportSignIn, setShowExportSignIn] = useState(false);
  const [pdfPreviewData, setPdfPreviewData] = useState<PdfPreviewData | null>(null);
  const pdfBlobUrlRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (pdfBlobUrlRef.current) {
        URL.revokeObjectURL(pdfBlobUrlRef.current);
      }
    };
  }, []);
  const [showToast, setShowToast] = useState(false);
  const [toastMessage, setToastMessage] = useState('');
  const [saving, setSaving] = useState(false);

  const [draftType, setDraftType] = useState<QuestionType | null>(null);
  const [draftContent, setDraftContent] = useState('');
  const [draftOptions, setDraftOptions] = useState<string[]>(['', '', '', '']);
  const [draftSection, setDraftSection] = useState<PaperSection>('');
  const [draftMarks, setDraftMarks] = useState(1);
  const [draftDifficulty, setDraftDifficulty] = useState<Difficulty>('medium');
  const [draftTypeHeader, setDraftTypeHeader] = useState('');
  const [draftIsOptional, setDraftIsOptional] = useState(false);
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [editingPQId, setEditingPQId] = useState<string | null>(null);

  // Classification & Taxonomy states for Question Editor
  const [draftCourseId, setDraftCourseId] = useState<string>('');
  const [draftSubjectId, setDraftSubjectId] = useState<string>('');
  const [draftCognitiveLevel, setDraftCognitiveLevel] = useState<CognitiveLevel>(DEFAULT_COGNITIVE_LEVEL);
  const [draftChapterId, setDraftChapterId] = useState<string>('');
  const [draftTopicId, setDraftTopicId] = useState<string>('');
  const [draftCategoryId, setDraftCategoryId] = useState<string>('');
  const [draftSubNumberingStyle, setDraftSubNumberingStyle] = useState<SubQuestionNumberingStyle | ''>('');

  // Inline "add new" inputs for lookups
  const [isAddingChapter, setIsAddingChapter] = useState(false);
  const [newChapterName, setNewChapterName] = useState('');
  const [isAddingTopic, setIsAddingTopic] = useState(false);
  const [newTopicName, setNewTopicName] = useState('');
  const [isAddingCategory, setIsAddingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');

  interface DraftSubquestion {
    id: string; // Used for React keys and temp identification
    questionId?: string; // Original question ID if editing
    pqId?: string; // Original paper_question ID if editing
    type: QuestionType;
    content: string;
    options: string[];
    marks: number;
    difficulty: Difficulty;
    isOptional?: boolean;
    isExpanded?: boolean;
    cognitiveLevel?: CognitiveLevel;
    subNumberingStyle?: SubQuestionNumberingStyle;
  }
  const [draftSubquestions, setDraftSubquestions] = useState<DraftSubquestion[]>([]);

  const [isConstructorOpen, setIsConstructorOpen] = useState(false);
  const [activeView, setActiveView] = useState<'tree' | 'add-question'>('tree');
  const [qParentId, setQParentId] = useState<string>('');
  const [isAddingNewSection, setIsAddingNewSection] = useState(false);
  const [newSectionName, setNewSectionName] = useState('');
  const [expandedNodes, setExpandedNodes] = useState<Record<string, boolean>>({});

  // Question Bank & UI States
  const [isQuestionBankOpen, setIsQuestionBankOpen] = useState(false);
  const [viewingQuestion, setViewingQuestion] = useState<ViewModalQuestion | null>(null);
  const [editingSection, setEditingSection] = useState<{ oldName: string; name: string; description: string } | null>(null);

  const [showMathDialog, setShowMathDialog] = useState(false);
  const [initialMathLatex, setInitialMathLatex] = useState('');
  const [showPaperSettings, setShowPaperSettings] = useState(false);
  const mathDialogCallbackRef = useRef<((latex: string) => void) | null>(null);

  // Exact Page-Fit Optimizer & Diagnostic Overlays (.no-print)
  const [showDeadSpace, setShowDeadSpace] = useState(false);
  const [showMarginGuides, setShowMarginGuides] = useState(false);
  const [previewZoom, setPreviewZoom] = useState(100);
  const [impossibleFitMsg, setImpossibleFitMsg] = useState<string | null>(null);
  const [pageMetrics, setPageMetrics] = useState<PageMetrics>({
    totalPages: 1,
    pageHeightPx: A4_HEIGHT_PX,
    totalContainerHeightPx: A4_HEIGHT_PX,
    contentHeightPx: 0,
    lastPageDeadSpacePx: 0,
    lastPageDeadSpaceMm: 0,
    nonFinalDeadSpaceMm: 0,
    lastPageFillRatio: 0,
    hasOversizedBlock: false,
    sheets: [{
      pageNum: 1,
      topPx: 0,
      heightPx: A4_HEIGHT_PX,
      deadSpacePx: 0,
      deadSpaceMm: 0,
      fillRatio: 0,
    }],
  });
  const editorCanvasRef = useRef<HTMLDivElement>(null);
  const isSortingDragRef = useRef(false);

  const pageFitConfig = paper?.headerConfig?.pageFit;
  const targetPages = pageFitConfig?.targetPages ?? 'auto';
  const layoutT = pageFitConfig?.layoutT ?? 0;
  const manualLayoutOverride = Boolean(pageFitConfig?.manualOverride);
  const breakMode: PageBreakMode = pageFitConfig?.breakMode ?? 'intact';
  const baseBodyFontPx = paper?.headerConfig?.bodyFontSize || paper?.headerConfig?.fontSize || 14;
  const layoutParams = useMemo(
    () => computeLayoutParams(layoutT, baseBodyFontPx),
    [layoutT, baseBodyFontPx]
  );

  const recomputePagination = useCallback(() => {
    const el = paperRef.current;
    if (!el || isSortingDragRef.current || resizeRef.current || dragImageRef.current) return;
    setPageMetrics(layoutPaperPages(el, breakMode, layoutParams.marginPx));
  }, [breakMode, layoutParams.marginPx]);

  const hasPaperMounted = Boolean(paper);

  // Paginate onto discrete A4 sheets synchronously before paint whenever content or typography changes
  useLayoutEffect(() => {
    recomputePagination();
  }, [
    hasPaperMounted,
    recomputePagination,
    paperQuestions,
    questions,
    layoutT,
    baseBodyFontPx,
    paper?.title,
    paper?.date,
    paper?.duration,
    paper?.courseId,
    paper?.subjectId,
    paper?.classId,
    paper?.instructions,
    paper?.headerConfig,
  ]);

  // Re-run pagination whenever any image decodes/resizes (including async base64 data-URI decode in Edge/Chromium) or fonts settle
  useEffect(() => {
    const el = paperRef.current;
    if (!el) return;
    let raf = 0;
    const scheduleUpdate = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => recomputePagination());
    };

    const ro = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => {
          scheduleUpdate();
        })
      : null;

    const headerEl = el.querySelector<HTMLElement>('.paper-header');
    if (ro && headerEl) {
      ro.observe(headerEl);
    }

    const observedImgs = new Set<HTMLImageElement>();
    const bindImages = () => {
      const imgs = Array.from(el.querySelectorAll('img'));
      imgs.forEach((img) => {
        if (observedImgs.has(img)) return;
        observedImgs.add(img);
        ro?.observe(img);
        if (!img.complete) {
          img.addEventListener('load', scheduleUpdate, { once: true });
          img.addEventListener('error', scheduleUpdate, { once: true });
        } else if (typeof img.decode === 'function') {
          void img.decode().then(scheduleUpdate).catch(() => undefined);
        }
      });
    };

    bindImages();

    const mo = typeof MutationObserver !== 'undefined'
      ? new MutationObserver(() => {
          bindImages();
        })
      : null;
    mo?.observe(el, { childList: true, subtree: true });

    if (document.fonts?.ready) {
      void document.fonts.ready.then(scheduleUpdate);
    }

    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
      mo?.disconnect();
      observedImgs.forEach((img) => {
        img.removeEventListener('load', scheduleUpdate);
        img.removeEventListener('error', scheduleUpdate);
      });
    };
  }, [hasPaperMounted, recomputePagination, paperQuestions, questions, paper?.instructions, paper?.headerConfig?.logoUrl]);

  const handleAutoFitZoom = useCallback(() => {
    const canvasEl = editorCanvasRef.current;
    if (!canvasEl) {
      setPreviewZoom(100);
      return;
    }
    const availW = canvasEl.clientWidth - 64;
    if (availW <= 0) {
      setPreviewZoom(100);
      return;
    }
    const fitPct = Math.round(Math.min(100, Math.max(40, (availW / A4_WIDTH_PX) * 100)) / 2) * 2;
    setPreviewZoom(fitPct);
  }, []);

  // Close drawers on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isQuestionBankOpen) setIsQuestionBankOpen(false);
        if (showPaperSettings) setShowPaperSettings(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isQuestionBankOpen, showPaperSettings]);

  // Auto-sync draft classification defaults from paper details
  useEffect(() => {
    if (paper) {
      if (!draftCourseId && paper.courseId) setDraftCourseId(paper.courseId);
      if (!draftSubjectId && paper.subjectId) setDraftSubjectId(paper.subjectId);
      if (!draftCategoryId && paper.headerConfig?.categoryId) setDraftCategoryId(paper.headerConfig.categoryId);
      if (!draftChapterId && paper.headerConfig?.chapterId) setDraftChapterId(paper.headerConfig.chapterId);
      if (!draftTopicId && paper.headerConfig?.topicId) setDraftTopicId(paper.headerConfig.topicId);
    }
  }, [
    paper?.courseId,
    paper?.subjectId,
    paper?.headerConfig?.categoryId,
    paper?.headerConfig?.chapterId,
    paper?.headerConfig?.topicId,
  ]);

  const [editingImage, setEditingImage] = useState<{
    imgElement: HTMLImageElement;
    imgIndex: number;
    originalHtml: string;
    originalWidth: number;
    contextSelector: string;
    onApply: (newHtml: string) => Promise<void> | void;
  } | null>(null);
  const [imageOverlayRect, setImageOverlayRect] = useState<{ top: number; left: number; width: number; height: number; clipTop: number; clipBottom: number; clipLeft: number; clipRight: number } | null>(null);
  const resizeRef = useRef<{ startX: number; startWidth: number } | null>(null);
  const dragImageRef = useRef<{ startX: number; startY: number; startMarginLeft: number; startMarginTop: number; moved: boolean } | null>(null);
  const [showCropModal, setShowCropModal] = useState(false);
  const [crop, setCrop] = useState<Crop>();
  const [completedCrop, setCompletedCrop] = useState<PixelCrop>();
  const imgRef = useRef<HTMLImageElement>(null);

  const getElementCssScale = useCallback((el: HTMLElement): number => {
    const r = el.getBoundingClientRect();
    const unscaledW = el.offsetWidth;
    if (unscaledW > 0 && r.width > 0) {
      return r.width / unscaledW;
    }
    return el.closest('#printable-paper') ? Math.max(0.25, previewZoom / 100) : 1;
  }, [previewZoom]);

  const getUnscaledImgWidth = useCallback((imgEl: HTMLImageElement): number => {
    if (imgEl.offsetWidth > 0) return Math.round(imgEl.offsetWidth);
    const scale = getElementCssScale(imgEl);
    return Math.round(imgEl.getBoundingClientRect().width / scale);
  }, [getElementCssScale]);

  const syncImgAttributesToDoc = useCallback((sourceImg: HTMLImageElement, targetImg: HTMLImageElement, newSrc?: string, overrideWidth?: number) => {
    if (newSrc && typeof newSrc === 'string') {
      targetImg.src = newSrc;
      targetImg.setAttribute('src', newSrc);
    }
    const container = (sourceImg.closest('.ql-editor, .q-text, .q-option-body, .q-option, .section-description-text, .paper-instructions-body') || sourceImg.parentElement) as HTMLElement | null;
    const containerMaxW = container && container.clientWidth > 0 ? container.clientWidth : 0;
    let widthVal = overrideWidth !== undefined ? overrideWidth : getUnscaledImgWidth(sourceImg);
    const curML = parseInt(sourceImg.style.marginLeft || sourceImg.getAttribute('data-x') || '0', 10);
    const numericML = !isNaN(curML) && sourceImg.style.marginLeft !== 'auto' ? Math.max(0, curML) : 0;
    if (containerMaxW > 0) {
      widthVal = Math.min(widthVal, Math.max(30, containerMaxW - numericML));
    }
    if (widthVal > 0) {
      targetImg.style.width = `${widthVal}px`;
      targetImg.setAttribute('width', `${widthVal}`);
    }
    targetImg.style.height = 'auto';
    targetImg.removeAttribute('height');
    targetImg.style.outline = '';

    if (sourceImg.style.display) targetImg.style.display = sourceImg.style.display;
    if (sourceImg.style.marginLeft) targetImg.style.marginLeft = sourceImg.style.marginLeft;
    else targetImg.style.removeProperty('margin-left');
    if (sourceImg.style.marginRight) targetImg.style.marginRight = sourceImg.style.marginRight;
    else targetImg.style.removeProperty('margin-right');
    if (sourceImg.style.marginTop) targetImg.style.marginTop = sourceImg.style.marginTop;
    else targetImg.style.removeProperty('margin-top');

    const dataX = sourceImg.getAttribute('data-x');
    const dataY = sourceImg.getAttribute('data-y');
    const dataAlign = sourceImg.getAttribute('data-align');
    if (dataX !== null) targetImg.setAttribute('data-x', dataX);
    else targetImg.removeAttribute('data-x');
    if (dataY !== null) targetImg.setAttribute('data-y', dataY);
    else targetImg.removeAttribute('data-y');
    if (dataAlign !== null) targetImg.setAttribute('data-align', dataAlign);
    else targetImg.removeAttribute('data-align');
  }, [getUnscaledImgWidth]);

  // Update overlay rect when editingImage changes or on scroll/resize
  useEffect(() => {
    if (!editingImage) { setImageOverlayRect(null); return; }

    const update = () => {
      let el = editingImage.imgElement;
      // React re-renders (like FullQuill recreating or dangerouslySetInnerHTML refreshing) 
      // can cause the img element to detach. Reconnect it!
      if (!document.body.contains(el)) {
        const candidates = Array.from(document.querySelectorAll(`${editingImage.contextSelector} img`)) as HTMLImageElement[];
        const validCandidates = candidates.filter(c => !c.closest('.measurement-container') && !c.closest('.paper-header'));
        const newEl = validCandidates.find(c => c.src === el.src) || validCandidates[editingImage.imgIndex];

        if (newEl) {
          el = newEl;
          editingImage.imgElement = el;
        } else {
          setImageOverlayRect(null);
          setEditingImage(null);
          return;
        }
      }

      if (el.style.outline) {
        el.style.outline = '';
      }

      const rect = el.getBoundingClientRect();
      const scrollParent = el.closest('.modal-content, .editor-content-area, .paper-preview-scroll, .editor-canvas');
      let clipTop = 0; let clipBottom = window.innerHeight; let clipLeft = 0; let clipRight = window.innerWidth;

      if (scrollParent) {
        const pRect = scrollParent.getBoundingClientRect();
        clipTop = pRect.top;
        clipBottom = pRect.bottom;
        clipLeft = pRect.left;
        clipRight = pRect.right;
      }

      if (rect.width === 0 || rect.height === 0) {
        setImageOverlayRect(null);
        return;
      }

      setImageOverlayRect({ top: rect.top, left: rect.left, width: rect.width, height: rect.height, clipTop, clipBottom, clipLeft, clipRight });
    };

    update();
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      if (editingImage?.imgElement && document.body.contains(editingImage.imgElement)) {
        editingImage.imgElement.style.outline = '';
      }
      window.removeEventListener('scroll', update, true); window.removeEventListener('resize', update);
    };
  }, [editingImage]);

  // Commit image transform (resize, drag move, alignment) immediately to Quill and React state
  const commitImageTransform = useCallback((overrideWidth?: number) => {
    if (!editingImage) return;
    const imgEl = editingImage.imgElement;
    const widthVal = overrideWidth !== undefined ? overrideWidth : getUnscaledImgWidth(imgEl);
    syncImgAttributesToDoc(imgEl, imgEl, undefined, widthVal);

    const qlEditor = imgEl.closest('.ql-editor');
    let updatedHtml = '';
    if (qlEditor) {
      updatedHtml = cleanImageHtml(qlEditor.innerHTML);
    } else {
      const parser = new DOMParser();
      const doc = parser.parseFromString(editingImage.originalHtml, 'text/html');
      const imgs = Array.from(doc.querySelectorAll('img'));
      const targetSrc = imgEl.getAttribute('src');
      const matchedByIdx = imgs[editingImage.imgIndex];
      if (matchedByIdx) {
        syncImgAttributesToDoc(imgEl, matchedByIdx, undefined, widthVal);
      } else {
        imgs.forEach(img => {
          if (img.getAttribute('src') === targetSrc || img.src === imgEl.src) {
            syncImgAttributesToDoc(imgEl, img, undefined, widthVal);
          }
        });
      }
      updatedHtml = cleanImageHtml(doc.body.innerHTML);
    }

    void editingImage.onApply(updatedHtml);

    setEditingImage(prev => prev ? {
      ...prev,
      originalHtml: updatedHtml,
      originalWidth: widthVal,
    } : null);

    const rect = imgEl.getBoundingClientRect();
    setImageOverlayRect(prev => prev ? {
      ...prev,
      top: rect.top,
      left: rect.left,
      width: rect.width,
      height: rect.height,
    } : null);
  }, [editingImage, syncImgAttributesToDoc, getUnscaledImgWidth]);

  const commitImageTransformRef = useRef(commitImageTransform);
  useEffect(() => {
    commitImageTransformRef.current = commitImageTransform;
  });

  // Global mouse handlers for corner drag resize & image drag-to-move
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!editingImage || !imageOverlayRect) return;

      if (resizeRef.current) {
        e.preventDefault();
        const imgEl = editingImage.imgElement;
        const scale = getElementCssScale(imgEl);
        const delta = (e.clientX - resizeRef.current.startX) / scale;
        let newWidth = Math.max(30, Math.round(resizeRef.current.startWidth + delta));
        const container = (imgEl.closest('.ql-editor, .q-text, .q-option-body, .q-option, .section-description-text, .paper-instructions-body') || imgEl.parentElement) as HTMLElement | null;
        if (container && container.clientWidth > 0) {
          const curML = parseInt(imgEl.style.marginLeft || imgEl.getAttribute('data-x') || '0', 10);
          const numericML = !isNaN(curML) && imgEl.style.marginLeft !== 'auto' ? Math.max(0, curML) : 0;
          newWidth = Math.min(newWidth, Math.max(30, container.clientWidth - numericML));
        }
        imgEl.style.width = `${newWidth}px`;
        imgEl.style.height = 'auto';
        const rect = imgEl.getBoundingClientRect();
        setImageOverlayRect({
          top: rect.top,
          left: rect.left,
          width: rect.width,
          height: rect.height,
          clipTop: imageOverlayRect.clipTop,
          clipBottom: imageOverlayRect.clipBottom,
          clipLeft: imageOverlayRect.clipLeft,
          clipRight: imageOverlayRect.clipRight
        });
        return;
      }

      if (dragImageRef.current) {
        const rawDeltaX = e.clientX - dragImageRef.current.startX;
        const rawDeltaY = e.clientY - dragImageRef.current.startY;
        if (!dragImageRef.current.moved && Math.abs(rawDeltaX) < 3 && Math.abs(rawDeltaY) < 3) {
          return;
        }
        e.preventDefault();
        dragImageRef.current.moved = true;
        document.body.style.cursor = 'grabbing';
        document.body.style.userSelect = 'none';

        const imgEl = editingImage.imgElement;
        const scale = getElementCssScale(imgEl);
        const deltaX = rawDeltaX / scale;
        const deltaY = rawDeltaY / scale;
        const container = (imgEl.closest('.ql-editor, .q-text, .q-option-body, .q-option, .section-description-text, .paper-instructions-body') || imgEl.parentElement) as HTMLElement | null;
        const imgUnscaledW = getUnscaledImgWidth(imgEl);
        const maxLeft = container && container.clientWidth > 0 ? Math.max(0, container.clientWidth - imgUnscaledW) : 600;

        const newMarginLeft = Math.max(0, Math.min(Math.round(maxLeft), Math.round(dragImageRef.current.startMarginLeft + deltaX)));
        const newMarginTop = Math.max(-20, Math.min(300, Math.round(dragImageRef.current.startMarginTop + deltaY)));

        imgEl.style.display = 'block';
        imgEl.style.marginLeft = `${newMarginLeft}px`;
        imgEl.style.marginRight = 'auto';
        imgEl.style.marginTop = `${newMarginTop}px`;
        imgEl.setAttribute('data-x', String(newMarginLeft));
        imgEl.setAttribute('data-y', String(newMarginTop));
        imgEl.removeAttribute('data-align');

        const rect = imgEl.getBoundingClientRect();
        setImageOverlayRect({
          top: rect.top,
          left: rect.left,
          width: rect.width,
          height: rect.height,
          clipTop: imageOverlayRect.clipTop,
          clipBottom: imageOverlayRect.clipBottom,
          clipLeft: imageOverlayRect.clipLeft,
          clipRight: imageOverlayRect.clipRight
        });
      }
    };

    const handleMouseUp = () => {
      let didTransform = false;
      if (resizeRef.current) {
        resizeRef.current = null;
        didTransform = true;
        if (editingImage?.imgElement) {
          const finalWidth = getUnscaledImgWidth(editingImage.imgElement);
          commitImageTransformRef.current(finalWidth);
        }
      }
      if (dragImageRef.current) {
        const wasMoved = dragImageRef.current.moved;
        dragImageRef.current = null;
        if (wasMoved && editingImage?.imgElement) {
          didTransform = true;
          commitImageTransformRef.current();
        }
      }
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      if (didTransform) {
        requestAnimationFrame(() => recomputePagination());
      }
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => { window.removeEventListener('mousemove', handleMouseMove); window.removeEventListener('mouseup', handleMouseUp); };
  }, [editingImage, imageOverlayRect, getElementCssScale, getUnscaledImgWidth, recomputePagination]);

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!editingImage) return;
    resizeRef.current = { startX: e.clientX, startWidth: getUnscaledImgWidth(editingImage.imgElement) };
    document.body.style.cursor = 'nwse-resize';
    document.body.style.userSelect = 'none';
  };

  const getImgCurrentOffsets = (imgEl: HTMLImageElement) => {
    const container = (imgEl.closest('.ql-editor, .q-text, .q-option-body, .q-option, .section-description-text, .paper-instructions-body') || imgEl.parentElement) as HTMLElement | null;
    let startMarginLeft = parseInt(imgEl.style.marginLeft || imgEl.getAttribute('data-x') || '0', 10);
    if (isNaN(startMarginLeft) || imgEl.style.marginLeft === 'auto') {
      if (container) {
        const scale = getElementCssScale(imgEl);
        startMarginLeft = Math.max(0, Math.round((imgEl.getBoundingClientRect().left - container.getBoundingClientRect().left) / scale));
      } else {
        startMarginLeft = 0;
      }
    }
    const startMarginTop = parseInt(imgEl.style.marginTop || imgEl.getAttribute('data-y') || '0', 10) || 0;
    return { startMarginLeft, startMarginTop };
  };

  const startImageDrag = (e: React.MouseEvent, targetImg?: HTMLImageElement) => {
    e.preventDefault();
    e.stopPropagation();
    const imgEl = targetImg || editingImage?.imgElement;
    if (!imgEl) return;
    const { startMarginLeft, startMarginTop } = getImgCurrentOffsets(imgEl);
    dragImageRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      startMarginLeft,
      startMarginTop,
      moved: false,
    };
  };

  const alignSelectedImage = (alignment: 'left' | 'center' | 'right') => {
    if (!editingImage) return;
    const imgEl = editingImage.imgElement;
    imgEl.style.display = 'block';
    imgEl.removeAttribute('data-x');
    imgEl.setAttribute('data-align', alignment);
    if (alignment === 'left') {
      imgEl.style.marginLeft = '0px';
      imgEl.style.marginRight = 'auto';
    } else if (alignment === 'center') {
      imgEl.style.marginLeft = 'auto';
      imgEl.style.marginRight = 'auto';
    } else {
      imgEl.style.marginLeft = 'auto';
      imgEl.style.marginRight = '0px';
    }
    commitImageTransform();
  };

  const applyImageEdit = useCallback(async (newSrc?: string, newWidth?: number) => {
    if (!editingImage) return;
    const currentWidth = newWidth !== undefined ? Math.round(newWidth) : getUnscaledImgWidth(editingImage.imgElement);
    const imgEl = editingImage.imgElement;
    syncImgAttributesToDoc(imgEl, imgEl, newSrc, currentWidth);

    const qlEditor = imgEl.closest('.ql-editor');
    let finalHtml = '';
    if (qlEditor) {
      finalHtml = cleanImageHtml(qlEditor.innerHTML);
    } else {
      const parser = new DOMParser();
      const doc = parser.parseFromString(editingImage.originalHtml, 'text/html');
      const imgs = Array.from(doc.querySelectorAll('img'));
      const targetSrc = imgEl.getAttribute('src');
      const matchedByIdx = imgs[editingImage.imgIndex];

      if (matchedByIdx) {
        syncImgAttributesToDoc(imgEl, matchedByIdx, newSrc, currentWidth);
      } else {
        imgs.forEach(img => {
          if (img.getAttribute('src') === targetSrc || img.src === imgEl.src) {
            syncImgAttributesToDoc(imgEl, img, newSrc, currentWidth);
          }
        });
      }
      finalHtml = cleanImageHtml(doc.body.innerHTML);
    }

    await editingImage.onApply(finalHtml);
    setEditingImage(null);
  }, [editingImage, syncImgAttributesToDoc, getUnscaledImgWidth]);

  // Click outside to apply edit and dismiss selection overlay
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (
        editingImage &&
        target !== editingImage.imgElement &&
        !target.closest('.rnd-handle') &&
        !target.closest('.crop-btn') &&
        !target.closest('.image-overlay-toolbar') &&
        !target.closest('.image-drag-surface') &&
        !target.closest('.modal-overlay') // Crop modal
      ) {
        void applyImageEdit();
      }
    };
    window.addEventListener('mousedown', handleOutsideClick);
    return () => window.removeEventListener('mousedown', handleOutsideClick);
  }, [editingImage, applyImageEdit]);

  const handleQuillImageClick = useCallback((imgElement: HTMLImageElement, htmlValue: string, onChange: (newHtml: string) => void, startEvent?: React.MouseEvent) => {
    const qlEditor = imgElement.closest('.ql-editor');
    const allImgs = qlEditor ? Array.from(qlEditor.querySelectorAll('img')) : [imgElement];
    const imgIndex = Math.max(0, allImgs.indexOf(imgElement));
    setEditingImage({
      imgElement,
      imgIndex,
      originalHtml: htmlValue,
      originalWidth: imgElement.getBoundingClientRect().width,
      contextSelector: '.rich-editor-wrapper',
      onApply: (newHtml) => onChange(newHtml),
    });
    if (startEvent) {
      startImageDrag(startEvent, imgElement);
    }
  }, []);

  const handlePaperImageMouseDown = useCallback((e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    if (target.tagName !== 'IMG') return;
    if (target.closest('.paper-header')) return;

    const imgElement = target as HTMLImageElement;
    if (imgElement.style.outline) {
      imgElement.style.outline = '';
    }

    const optionEl = imgElement.closest('.q-option[data-option-index]') as HTMLElement | null;
    const questionHolder = imgElement.closest('[data-question-id]') as HTMLElement | null;
    const sectionDescEl = imgElement.closest('.section-description-text[data-section-name]') as HTMLElement | null;
    const instructionsEl = imgElement.closest('.paper-instructions-body') as HTMLElement | null;

    if (optionEl && questionHolder) {
      const qId = questionHolder.getAttribute('data-question-id');
      const optIdx = parseInt(optionEl.getAttribute('data-option-index') || '0', 10);
      const q = questions.find(item => item.id === qId);
      if (!q || !q.options) return;
      const imgs = Array.from(optionEl.querySelectorAll('img'));
      const imgIndex = Math.max(0, imgs.indexOf(imgElement));
      setEditingImage({
        imgElement,
        imgIndex,
        originalHtml: q.options[optIdx] || '',
        originalWidth: imgElement.getBoundingClientRect().width,
        contextSelector: `#printable-paper [data-question-id="${q.id}"] .q-option[data-option-index="${optIdx}"]`,
        onApply: async (newHtml) => {
          const latestQ = useStore.getState().questions.find(item => item.id === q.id) || q;
          const nextOpts = [...(latestQ.options || [])];
          nextOpts[optIdx] = newHtml;
          await updateQuestion(q.id, { options: nextOpts });
        },
      });
      startImageDrag(e, imgElement);
      return;
    }

    if (questionHolder) {
      const qId = questionHolder.getAttribute('data-question-id');
      const q = questions.find(item => item.id === qId);
      if (!q) return;
      const textContainer = (imgElement.closest('.q-text') || questionHolder) as HTMLElement;
      const imgs = Array.from(textContainer.querySelectorAll('img'));
      const imgIndex = Math.max(0, imgs.indexOf(imgElement));
      setEditingImage({
        imgElement,
        imgIndex,
        originalHtml: q.content || '',
        originalWidth: imgElement.getBoundingClientRect().width,
        contextSelector: `#printable-paper [data-question-id="${q.id}"] .q-text`,
        onApply: async (newHtml) => {
          await updateQuestion(q.id, { content: newHtml });
        },
      });
      startImageDrag(e, imgElement);
      return;
    }

    if (sectionDescEl && paper) {
      const secName = sectionDescEl.getAttribute('data-section-name') || '';
      const imgs = Array.from(sectionDescEl.querySelectorAll('img'));
      const imgIndex = Math.max(0, imgs.indexOf(imgElement));
      const origDesc = paper.headerConfig?.sectionDescriptions?.[secName] || '';
      setEditingImage({
        imgElement,
        imgIndex,
        originalHtml: origDesc,
        originalWidth: imgElement.getBoundingClientRect().width,
        contextSelector: `#printable-paper .section-description-text[data-section-name="${secName}"]`,
        onApply: async (newHtml) => {
          await handleUpdateHeaderConfig({
            sectionDescriptions: {
              ...(paper.headerConfig?.sectionDescriptions || {}),
              [secName]: newHtml,
            },
          });
        },
      });
      startImageDrag(e, imgElement);
      return;
    }

    if (instructionsEl && paper) {
      const imgs = Array.from(instructionsEl.querySelectorAll('img'));
      const imgIndex = Math.max(0, imgs.indexOf(imgElement));
      setEditingImage({
        imgElement,
        imgIndex,
        originalHtml: paper.instructions || '',
        originalWidth: imgElement.getBoundingClientRect().width,
        contextSelector: '#printable-paper .paper-instructions-body',
        onApply: async (newHtml) => {
          await updateQuestionPaper(paper.id, { instructions: newHtml });
        },
      });
      startImageDrag(e, imgElement);
    }
  }, [questions, paper, updateQuestion, updateQuestionPaper]);

  const openMathDialog = useCallback((onInsert: (latex: string) => void, initialLatex: string = '') => {
    setEditingImage(null);
    mathDialogCallbackRef.current = onInsert;
    setInitialMathLatex(initialLatex || '');
    setShowMathDialog(true);
  }, []);

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const paperRef = useRef<HTMLDivElement>(null);
  const [loadingPaper, setLoadingPaper] = useState(() => !questionPapers.some(qp => qp.id === id));
  const [loadingQuestions, setLoadingQuestions] = useState(() => {
    if (!id || isGuestUser(user)) return false;
    const pqs = paperQuestions.get(id);
    if (!pqs) return true;
    const qSet = new Set(questions.map(q => q.id));
    return !pqs.every(pq => qSet.has(pq.questionId));
  });

  useEffect(() => {
    let active = true;
    let idleTimer: ReturnType<typeof setTimeout> | null = null;

    if (id) {
      setCurrentPaper(id);
      const state = useStore.getState();
      const existingPqs = state.paperQuestions.get(id);
      const existingQIds = new Set(state.questions.map(q => q.id));
      const alreadyHasCompleteQuestions =
        isGuestUser(state.user) ||
        Boolean(existingPqs && existingPqs.every(pq => existingQIds.has(pq.questionId)));

      setLoadingQuestions(!alreadyHasCompleteQuestions);

      // 1. FIRST PRIORITY: `paper_questions?select=*,questions(*)` with zero competing bulk requests
      const primaryQuestionsPromise = fetchPaperQuestions(id);

      // Fetch single-paper metadata ONLY if not already in memory (avoids full qp_metadata scan)
      if (!state.questionPapers.some(qp => qp.id === id)) {
        setLoadingPaper(true);
        void fetchQuestionPaperById(id).finally(() => {
          if (!active) return;
          if (!useStore.getState().questionPapers.some(qp => qp.id === id)) {
            void fetchQuestionPapers().finally(() => {
              if (active) setLoadingPaper(false);
            });
          } else {
            setLoadingPaper(false);
          }
        });
      } else {
        setLoadingPaper(false);
      }

      // 2. Only AFTER `paper_questions` finishes, load header lookups and defer heavy bank caches to idle
      void primaryQuestionsPromise.finally(() => {
        if (!active) return;
        setLoadingQuestions(false);
        void fetchCourses();
        void fetchSubjects();
        void fetchClasses();

        idleTimer = setTimeout(() => {
          if (!active) return;
          void fetchQuestionPapers();
          void fetchQuestions();
          void fetchSharedQuestions();
          void fetchLookups();
        }, 250);
      });
    }

    return () => {
      active = false;
      if (idleTimer) clearTimeout(idleTimer);
    };
  }, [id, user?.id, fetchQuestionPaperById, fetchQuestionPapers, fetchPaperQuestions, fetchQuestions, fetchSharedQuestions, fetchCourses, fetchSubjects, fetchClasses, fetchLookups, setCurrentPaper]);

  // Refresh academic setup lists whenever Paper Settings drawer is opened
  useEffect(() => {
    if (showPaperSettings && user?.id) {
      fetchCourses();
      fetchSubjects();
      fetchClasses();
      fetchLookups();
    }
  }, [showPaperSettings, user?.id, fetchCourses, fetchSubjects, fetchClasses, fetchLookups]);

  const paperQuestionsList = useMemo(() => {
    return paperQuestions.get(id || '') || [];
  }, [paperQuestions, id]);

  const questionsById = useMemo(() => {
    const map = new Map<string, Question>();
    for (const q of questions) {
      map.set(q.id, q);
    }
    return map;
  }, [questions]);

  const childrenByParentId = useMemo(() => {
    const map = new Map<string, PaperQuestion[]>();
    for (const pq of paperQuestionsList) {
      if (pq.parentId) {
        const list = map.get(pq.parentId);
        if (list) list.push(pq);
        else map.set(pq.parentId, [pq]);
      }
    }
    return map;
  }, [paperQuestionsList]);

  // Tree building logic
  const sections = useMemo(() => {
    const secMap = new Map<string, any>();
    const pqMap = new Map<string, any>();

    paperQuestionsList.forEach(pq => {
      const q = questionsById.get(pq.questionId);
      pqMap.set(pq.id, { ...pq, text: q?.content, type: q?.questionType, options: q?.options, children: [] });
    });

    paperQuestionsList.forEach(pq => {
      const node = pqMap.get(pq.id);
      if (pq.parentId) {
        if (pqMap.has(pq.parentId)) {
          pqMap.get(pq.parentId).children.push(node);
        }
      } else {
        if (!secMap.has(pq.section)) {
          secMap.set(pq.section, { id: pq.section, title: pq.section, questions: [] });
        }
        secMap.get(pq.section).questions.push(node);
      }
    });

    return Array.from(secMap.values());
  }, [paperQuestionsList, questionsById]);


  const getAllQuestionsFlat = (qs: any[], excludeId?: string | null, depth = 0): any[] => {
    let result: any[] = [];
    qs.forEach((q) => {
      if (excludeId && q.id === excludeId) return;

      let text = q.text ? q.text.replace(/<[^>]*>?/gm, '') : 'Empty';
      // Decode common HTML entities that come from Quill
      text = text.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&quot;/g, '"');
      text = text.trim().substring(0, 45);

      const prefix = depth > 0 ? '' : '';
      result.push({ id: q.id, label: `${prefix}${text}...` });
      if (q.children && q.children.length > 0) {
        result = result.concat(getAllQuestionsFlat(q.children, excludeId, depth + 1));
      }
    });
    return result;
  };

  const selectedSectionObj = sections.find(s => s.id === draftSection);
  const parentCandidates = selectedSectionObj ? getAllQuestionsFlat(selectedSectionObj.questions, editingPQId) : [];

  const toggleExpand = (id: string) => {
    setExpandedNodes(prev => ({ ...prev, [id]: !prev[id] }));
  };



  const showToastMessage = (message: string) => {
    setToastMessage(message);
    setShowToast(true);
    setTimeout(() => setShowToast(false), 3000);
  };

  const handleMoveTopLevelQuestion = async (pqId: string, direction: 'up' | 'down') => {
    if (!id) return;
    const topLevelPQs = paperQuestionsList.filter(pq => !pq.parentId);
    const currentIndex = topLevelPQs.findIndex(pq => pq.id === pqId);
    if (currentIndex === -1) return;
    const targetIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1;
    if (targetIndex < 0 || targetIndex >= topLevelPQs.length) return;

    // Helper to get all descendant IDs of a question
    const getSubtree = (parentId: string): PaperQuestion[] => {
      const parent = paperQuestionsList.find(p => p.id === parentId);
      if (!parent) return [];
      const children = paperQuestionsList.filter(p => p.parentId === parentId);
      return [parent, ...children.flatMap(c => getSubtree(c.id))];
    };

    // Swap top-level questions in the topLevel array
    const newTopLevel = arrayMove(topLevelPQs, currentIndex, targetIndex);

    // Reconstruct full list preserving each question's entire subtree
    const reconstructedList: PaperQuestion[] = [];
    for (const top of newTopLevel) {
      reconstructedList.push(...getSubtree(top.id));
    }

    // Append any stray questions if any
    for (const pq of paperQuestionsList) {
      if (!reconstructedList.some(item => item.id === pq.id)) {
        reconstructedList.push(pq);
      }
    }

    await reorderPaperQuestions(id, reconstructedList);
  };

  const handleMoveSubQuestion = async (subPQId: string, direction: 'up' | 'down') => {
    if (!id) return;
    const targetPQ = paperQuestionsList.find(pq => pq.id === subPQId);
    if (!targetPQ || !targetPQ.parentId) return;

    // Find all sibling subquestions under the same parent
    const siblings = paperQuestionsList.filter(pq => pq.parentId === targetPQ.parentId);
    const currentIndex = siblings.findIndex(pq => pq.id === subPQId);
    if (currentIndex === -1) return;
    const targetIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1;
    if (targetIndex < 0 || targetIndex >= siblings.length) return;

    const swappedSiblings = arrayMove(siblings, currentIndex, targetIndex);

    // Replace the siblings in paperQuestionsList while keeping everything else untouched
    const siblingIds = new Set(siblings.map(s => s.id));
    const siblingQueue = [...swappedSiblings];
    const newList = paperQuestionsList.map(pq => {
      if (siblingIds.has(pq.id)) {
        return siblingQueue.shift()!;
      }
      return pq;
    });

    await reorderPaperQuestions(id, newList);
  };

  const handleSaveSectionEdit = async (oldName: string, newName: string, description: string) => {
    if (!paper) return;
    const trimmedNew = newName.trim();
    if (!trimmedNew) return;

    // Update section name in paper_questions if renamed
    if (oldName !== trimmedNew) {
      const pqsToUpdate = paperQuestionsList.filter(pq => pq.section === oldName);
      for (const pq of pqsToUpdate) {
        await updatePaperQuestion(pq.id, { section: trimmedNew });
      }
    }

    // Update descriptions in headerConfig
    const existingDescs = { ...(paper.headerConfig?.sectionDescriptions || {}) };
    if (oldName !== trimmedNew) {
      delete existingDescs[oldName];
    }
    existingDescs[trimmedNew] = description;

    // Also update customSections list if needed
    let customSections = [...(paper.headerConfig?.customSections || [])];
    if (oldName !== trimmedNew) {
      customSections = customSections.map(s => s === oldName ? trimmedNew : s);
      if (!customSections.includes(trimmedNew)) {
        customSections.push(trimmedNew);
      }
    }

    await handleUpdateHeaderConfig({
      sectionDescriptions: existingDescs,
      customSections,
    });

    showToastMessage('Section updated');
  };

  const distinctSections = useMemo(() => {
    const seen = new Set<string>();
    const res: string[] = [];
    for (const pq of paperQuestionsList) {
      if (!seen.has(pq.section)) {
        seen.add(pq.section);
        res.push(pq.section);
      }
    }
    return res;
  }, [paperQuestionsList]);

  const sectionTotalMarks = useMemo(() => {
    const map: Record<string, number> = {};
    for (const pq of paperQuestionsList) {
      map[pq.section] = (map[pq.section] || 0) + (pq.marks || 0);
    }
    return map;
  }, [paperQuestionsList]);

  const handleMoveSection = async (section: string, direction: 'up' | 'down') => {
    if (!id) return;
    const secIdx = distinctSections.indexOf(section);
    if (secIdx === -1) return;
    const targetSecIdx = direction === 'up' ? secIdx - 1 : secIdx + 1;
    if (targetSecIdx < 0 || targetSecIdx >= distinctSections.length) return;

    const targetSection = distinctSections[targetSecIdx];
    const newOrderSections = [...distinctSections];
    newOrderSections[secIdx] = targetSection;
    newOrderSections[targetSecIdx] = section;

    const grouped: Record<string, PaperQuestion[]> = {};
    for (const s of newOrderSections) grouped[s] = [];
    for (const pq of paperQuestionsList) {
      if (grouped[pq.section]) {
        grouped[pq.section].push(pq);
      } else {
        grouped[pq.section] = [pq];
      }
    }

    const newList: PaperQuestion[] = [];
    for (const s of newOrderSections) {
      if (grouped[s]) newList.push(...grouped[s]);
    }
    for (const pq of paperQuestionsList) {
      if (!newList.some(item => item.id === pq.id)) {
        newList.push(pq);
      }
    }

    await reorderPaperQuestions(id, newList);
  };

  const handleOpenAddQuestion = () => {
    if (sections.length > 0 && !draftSection) setDraftSection(sections[0].id);
    if (!draftType) setDraftType('subjective');
    setEditingQuestionId(null);
    setEditingPQId(null);
    setDraftContent('');
    setDraftOptions(['', '', '', '']);
    setDraftSubquestions([]);
    setDraftCourseId(paper?.courseId || '');
    setDraftSubjectId(paper?.subjectId || '');
    setDraftCognitiveLevel(DEFAULT_COGNITIVE_LEVEL);
    setDraftChapterId('');
    setDraftTopicId('');
    setDraftCategoryId('');
    setDraftSubNumberingStyle('');
    setQParentId('');
    setActiveView('add-question');
    setIsConstructorOpen(true);
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    isSortingDragRef.current = false;
    const { active, over } = event;
    if (over && active.id !== over.id && id) {
      const oldIndex = paperQuestionsList.findIndex(pq => pq.id === active.id);
      const newIndex = paperQuestionsList.findIndex(pq => pq.id === over.id);
      const newList = arrayMove(paperQuestionsList, oldIndex, newIndex);
      await reorderPaperQuestions(id, newList);
    } else {
      recomputePagination();
    }
  };

  const handleAddOption = () => {
    setDraftOptions(prev => [...prev, '']);
  };

  const handleRemoveOption = (index: number) => {
    setDraftOptions(prev => prev.filter((_, i) => i !== index));
  };

  const handleAddDraftSubquestion = () => {
    setDraftSubquestions(prev => [
      ...prev,
      {
        id: Math.random().toString(36).substring(2, 9),
        type: 'subjective',
        content: '',
        options: ['', '', '', ''],
        marks: 1,
        difficulty: 'medium',
        cognitiveLevel: 'understand',
        subNumberingStyle: undefined,
        isExpanded: true
      }
    ]);
  };

  const handleUpdateDraftSubquestion = (id: string, field: keyof DraftSubquestion, value: any) => {
    setDraftSubquestions(prev => prev.map(sq => sq.id === id ? { ...sq, [field]: value } : sq));
  };

  const handleRemoveDraftSubquestion = (id: string) => {
    setDraftSubquestions(prev => prev.filter(sq => sq.id !== id));
  };

  const handleCancelDraft = () => {
    setDraftType(null);
    setDraftContent('');
    setDraftOptions(['', '', '', '']);
    setDraftSubquestions([]);
    setEditingQuestionId(null);
    setEditingPQId(null);
    setQParentId('');
    setDraftMarks(1);
    setDraftIsOptional(false);
    setDraftCourseId(paper?.courseId || '');
    setDraftSubjectId(paper?.subjectId || '');
    setDraftCognitiveLevel(DEFAULT_COGNITIVE_LEVEL);
    setDraftChapterId('');
    setDraftTopicId('');
    setDraftCategoryId('');
    setDraftSubNumberingStyle('');
    setIsAddingChapter(false);
    setIsAddingTopic(false);
    setIsAddingCategory(false);
    setActiveView('tree');
  };

  const handleAddDraftToPaper = async () => {
    if (!id || !draftType || !draftContent.trim()) return;

    if (paper?.maxMarks && !draftIsOptional) {
      let proposedTotal = totalMarks;
      if (editingQuestionId && editingPQId) {
        const oldPQ = paperQuestionsList.find(pq => pq.id === editingPQId);
        if (oldPQ && !oldPQ.parentId && !oldPQ.isOptional) {
          proposedTotal = proposedTotal - oldPQ.marks + (draftType === 'text' ? 0 : draftMarks);
        }
      } else {
        if (!qParentId) {
          proposedTotal += (draftType === 'text' ? 0 : draftMarks);
        }
      }
      if (proposedTotal > paper.maxMarks) {
        window.alert(`Error: Total marks (${proposedTotal}) cannot exceed the maximum marks provided in the paper settings (${paper.maxMarks}).`);
        return;
      }
    }

    setSaving(true);
    if (editingImage) {
      setEditingImage(null);
    }
    try {
      const options = draftType === 'mcq' ? draftOptions.filter(o => o.trim()) : [];
      let currentParentId = qParentId || undefined;
      const finalMarks = draftType === 'text' ? 0 : draftMarks;
      const cleanedDraftContent = cleanImageHtml(draftContent.trim());

      const resolvedCourseId = draftCourseId || paper?.courseId;
      const resolvedSubjectId = draftSubjectId || paper?.subjectId;

      const meta: QuestionMeta = {
        courseId: resolvedCourseId,
        subjectId: resolvedSubjectId,
        classId: paper?.classId,
        chapterId: draftChapterId || undefined,
        topicId: draftTopicId || undefined,
        categoryId: draftCategoryId || undefined,
        cognitiveLevel: draftCognitiveLevel,
      };

      // If we are editing an existing question, update it instead of creating a new one
      if (editingQuestionId && editingPQId) {
        await updateQuestion(editingQuestionId, {
          content: cleanedDraftContent,
          questionType: draftType,
          options: options.length > 0 ? options : [],
          difficulty: draftDifficulty,
          typeHeader: draftTypeHeader || undefined,
          courseId: resolvedCourseId,
          subjectId: resolvedSubjectId,
          classId: paper?.classId,
          chapterId: draftChapterId || undefined,
          topicId: draftTopicId || undefined,
          categoryId: draftCategoryId || undefined,
          cognitiveLevel: draftCognitiveLevel,
          subNumberingStyle: draftSubNumberingStyle || undefined,
        });
        await updatePaperQuestion(editingPQId, {
          marks: finalMarks,
          section: draftSection,
          parentId: currentParentId || null,
          isOptional: draftIsOptional,
          chapterId: draftChapterId || undefined,
          topicId: draftTopicId || undefined,
          categoryId: draftCategoryId || undefined,
          cognitiveLevel: draftCognitiveLevel,
          subNumberingStyle: draftSubNumberingStyle || undefined,
        });
        currentParentId = editingPQId;
      } else {
        // Creating a new question
        const result = await createAndAddQuestion(
          id,
          cleanedDraftContent,
          draftType,
          options.length > 0 ? options : undefined,
          draftSection,
          currentParentId,
          finalMarks,
          resolvedCourseId,
          resolvedSubjectId,
          paper?.classId,
          draftDifficulty,
          undefined,
          undefined,
          draftTypeHeader || undefined,
          draftIsOptional,
          undefined,
          'ORIGINAL',
          meta,
          draftSubNumberingStyle || undefined
        );
        if (result) {
          currentParentId = result;
        } else {
          showToastMessage('Failed to add main question. Check console.');
          return;
        }
      }

      // Find deleted subquestions
      if (currentParentId) {
        const originalChildren = paperQuestionsList.filter(q => q.parentId === currentParentId);
        const currentSubqIds = new Set(draftSubquestions.map(sq => sq.pqId).filter(Boolean));
        for (const child of originalChildren) {
          if (!currentSubqIds.has(child.id)) {
            await removeQuestionFromPaper(paper?.id || id, child.id);
          }
        }
      }

      // Create or update all draft subquestions
      for (const sq of draftSubquestions) {
        const cleanedSqContent = cleanImageHtml(sq.content.trim());
        if (!cleanedSqContent) continue;
        const sqOptions = sq.type === 'mcq' ? sq.options.filter(o => o.trim()) : [];
        const sqMarks = sq.type === 'text' ? 0 : sq.marks;
        if (sq.questionId && sq.pqId) {
          // Update existing
          await updateQuestion(sq.questionId, {
            content: cleanedSqContent,
            questionType: sq.type,
            options: sqOptions.length > 0 ? sqOptions : [],
            difficulty: sq.difficulty,
            cognitiveLevel: sq.cognitiveLevel || 'understand',
            subNumberingStyle: sq.subNumberingStyle || undefined,
          });
          await updatePaperQuestion(sq.pqId, {
            marks: sqMarks,
            isOptional: sq.isOptional || false,
            cognitiveLevel: sq.cognitiveLevel || 'understand',
            subNumberingStyle: sq.subNumberingStyle || undefined,
          });
        } else {
          // Create new
          const sqMeta: QuestionMeta = {
            courseId: resolvedCourseId,
            subjectId: resolvedSubjectId,
            classId: paper?.classId,
            chapterId: draftChapterId || undefined,
            topicId: draftTopicId || undefined,
            categoryId: draftCategoryId || undefined,
            cognitiveLevel: sq.cognitiveLevel || 'understand',
          };
          await createAndAddQuestion(
            id,
            cleanedSqContent,
            sq.type,
            sqOptions.length > 0 ? sqOptions : undefined,
            draftSection,
            currentParentId,
            sqMarks,
            resolvedCourseId,
            resolvedSubjectId,
            paper?.classId,
            sq.difficulty,
            undefined,
            undefined,
            undefined,
            sq.isOptional || false,
            undefined,
            'ORIGINAL',
            sqMeta,
            sq.subNumberingStyle || undefined
          );
        }
      }

      showToastMessage(editingQuestionId ? 'Question updated!' : 'Question added!');
      setDraftType(null);
      setDraftContent('');
      setDraftOptions(['', '', '', '']);
      setDraftSubquestions([]);
      setDraftIsOptional(false);
      setDraftCognitiveLevel(DEFAULT_COGNITIVE_LEVEL);
      setDraftChapterId('');
      setDraftTopicId('');
      setDraftCategoryId('');
      setDraftSubNumberingStyle('');
      setEditingQuestionId(null);
      setEditingPQId(null);
      setQParentId('');
      setActiveView('tree');
      setIsConstructorOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateHeaderConfig = async (updates: Partial<any>) => {
    if (!paper) return;
    const newConfig = { ...(paper.headerConfig || {}), ...updates };
    await updateQuestionPaper(paper.id, { headerConfig: newConfig });
  };

  // Binary search solver for Exact Target Pages (1..4) on the live #printable-paper DOM
  const solveTargetPages = (target: 'auto' | 1 | 2 | 3 | 4, nextBreakMode: PageBreakMode = breakMode) => {
    if (!paper) return;
    if (target === 'auto') {
      setImpossibleFitMsg(null);
      void handleUpdateHeaderConfig({
        pageFit: {
          ...(paper.headerConfig?.pageFit || {}),
          targetPages: 'auto',
          layoutT: 0,
          manualOverride: false,
          breakMode: nextBreakMode,
        },
      });
      return;
    }

    const paperEl = paperRef.current;
    if (!paperEl) {
      void handleUpdateHeaderConfig({
        pageFit: {
          ...(paper.headerConfig?.pageFit || {}),
          targetPages: target,
          manualOverride: false,
          breakMode: nextBreakMode,
        },
      });
      return;
    }

    // Temporarily apply candidate t CSS variables directly on DOM to measure exact page count
    const savedStyle = paperEl.getAttribute('style') || '';
    const savedMcq = paperEl.getAttribute('data-mcq-cols');
    const paperPageEl = paperEl.querySelector<HTMLElement>('.paper-page');
    const savedPagePadding = paperPageEl?.style.padding || '';

    const probeT = (candidateT: number): number => {
      const p = computeLayoutParams(candidateT, baseBodyFontPx);
      paperEl.style.setProperty('--spacing-question-gap', `${p.qGap.toFixed(2)}px`);
      paperEl.style.setProperty('--spacing-subq-gap', `${p.subGap.toFixed(2)}px`);
      paperEl.style.setProperty('--paper-line-height', `${p.lineHeight.toFixed(3)}`);
      paperEl.style.setProperty('--pf-page-margin', `${p.marginMm.toFixed(2)}mm`);
      paperEl.style.setProperty('--pf-body-font-px', `${(baseBodyFontPx * p.fontScale).toFixed(2)}px`);
      const maxSafeImgH = candidateT > 0.5
        ? Math.round(p.imgMaxH)
        : Math.max(240, Math.floor(A4_HEIGHT_PX - p.marginPx * 2 - 48));
      paperEl.style.setProperty('--pf-img-max-h', `${maxSafeImgH}px`);
      paperEl.setAttribute('data-mcq-cols', String(p.mcqCols));
      if (paperPageEl) {
        paperPageEl.style.padding = `${p.marginMm.toFixed(2)}mm`;
      }
      return layoutPaperPages(paperEl, nextBreakMode, p.marginPx).totalPages;
    };

    const minReadablePages = probeT(1.0);
    let winningT = 1.0;
    let impossible: string | null = null;

    if (minReadablePages > target) {
      winningT = 1.0;
      impossible = `This paper requires at least ${minReadablePages} pages at the 10pt readability floor. Showing ${minReadablePages}-page compact fit.`;
    } else {
      let lo = -0.25;
      let hi = 1.0;
      for (let i = 0; i < 12; i++) {
        const mid = (lo + hi) / 2;
        if (probeT(mid) <= target) {
          winningT = mid;
          hi = mid;
        } else {
          lo = mid;
        }
      }
      winningT = Math.round(winningT * 100) / 100;
    }

    // Restore inline probe overrides before committing React state
    if (savedStyle) paperEl.setAttribute('style', savedStyle);
    else paperEl.removeAttribute('style');
    if (savedMcq !== null) paperEl.setAttribute('data-mcq-cols', savedMcq);
    else paperEl.removeAttribute('data-mcq-cols');
    if (paperPageEl) paperPageEl.style.padding = savedPagePadding;
    layoutPaperPages(paperEl, breakMode, layoutParams.marginPx);

    setImpossibleFitMsg(impossible);
    void handleUpdateHeaderConfig({
      pageFit: {
        ...(paper.headerConfig?.pageFit || {}),
        targetPages: target,
        layoutT: winningT,
        manualOverride: false,
        breakMode: nextBreakMode,
      },
    });
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        handleUpdateHeaderConfig({ logoUrl: reader.result as string });
      };
      reader.readAsDataURL(file);
    }
  };


  const handleRemovePQ = (_pqId: string, questionId: string) => {
    if (id) {
      removeQuestionFromPaper(id, questionId);
      if (selectedPQId === _pqId) setSelectedPQId(null);
      showToastMessage('Question removed');
    }
  };

  const handleCopyQuestion = async (pqId: string) => {
    if (!id) return;
    const targetPQ = paperQuestionsList.find(pq => pq.id === pqId);
    if (!targetPQ) return;

    const collectSubtreeIds = (rootId: string): string[] => {
      const children = paperQuestionsList.filter(pq => pq.parentId === rootId);
      const ids = [rootId];
      for (const child of children) {
        ids.push(...collectSubtreeIds(child.id));
      }
      return ids;
    };

    const originalSubtreeIds = collectSubtreeIds(pqId);
    const createdPQIds: string[] = [];

    const cloneNode = async (sourcePQ: PaperQuestion, newParentId?: string): Promise<string | null> => {
      const sourceQ = questions.find(q => q.id === sourcePQ.questionId);
      if (!sourceQ) return null;

      const meta: QuestionMeta = {
        courseId: sourceQ.courseId || paper?.courseId,
        subjectId: sourceQ.subjectId || paper?.subjectId,
        classId: sourceQ.classId || paper?.classId,
        chapterId: sourcePQ.chapterId || sourceQ.chapterId,
        topicId: sourcePQ.topicId || sourceQ.topicId,
        categoryId: sourcePQ.categoryId || sourceQ.categoryId,
        cognitiveLevel: sourcePQ.cognitiveLevel || sourceQ.cognitiveLevel || DEFAULT_COGNITIVE_LEVEL,
      };

      const newPQId = await createAndAddQuestion(
        id,
        sourceQ.content,
        sourceQ.questionType,
        sourceQ.options && sourceQ.options.length > 0 ? [...sourceQ.options] : undefined,
        sourcePQ.section,
        newParentId,
        sourcePQ.marks,
        meta.courseId,
        meta.subjectId,
        meta.classId,
        sourceQ.difficulty || 'medium',
        undefined,
        undefined,
        sourceQ.typeHeader,
        sourcePQ.isOptional || false,
        undefined,
        'ORIGINAL',
        meta,
        sourcePQ.subNumberingStyle || sourceQ.subNumberingStyle
      );

      if (newPQId) {
        createdPQIds.push(newPQId);
        const childPQs = paperQuestionsList.filter(pq => pq.parentId === sourcePQ.id);
        for (const childPQ of childPQs) {
          await cloneNode(childPQ, newPQId);
        }
      }
      return newPQId;
    };

    await cloneNode(targetPQ, targetPQ.parentId || undefined);

    if (createdPQIds.length > 0) {
      const currentPaperPQs = [
        ...(useStore.getState().paperQuestions.get(id) || []),
      ];

      const createdSet = new Set(createdPQIds);
      const withoutCreated = currentPaperPQs.filter(pq => !createdSet.has(pq.id));
      const createdNodes = createdPQIds
        .map(cid => currentPaperPQs.find(pq => pq.id === cid))
        .filter((pq): pq is PaperQuestion => Boolean(pq));

      const lastOrigId = originalSubtreeIds[originalSubtreeIds.length - 1];
      const insertAfterIdx = withoutCreated.findIndex(pq => pq.id === lastOrigId);
      if (insertAfterIdx !== -1) {
        const reordered = [
          ...withoutCreated.slice(0, insertAfterIdx + 1),
          ...createdNodes,
          ...withoutCreated.slice(insertAfterIdx + 1),
        ];
        await reorderPaperQuestions(id, reordered);
      }
      showToastMessage('Question copied!');
    }
  };



  const handleEditQuestion = (pqId?: string) => {
    const targetId = pqId || selectedPQId;
    const pq = paperQuestionsList.find(pq => pq.id === targetId);
    if (!pq) return;
    const q = questions.find(q => q.id === pq.questionId);
    if (!q) return;
    setEditingQuestionId(q.id);
    setEditingPQId(pq.id);
    setDraftType(q.questionType);
    setDraftContent(q.content);
    const opts = q.options || [];
    setDraftOptions(opts.length > 0 ? [...opts] : ['', '', '', '']);
    setDraftSection(pq.section);
    setDraftMarks(pq.marks);
    setDraftDifficulty(q.difficulty || 'medium');
    setDraftTypeHeader(q.typeHeader || '');
    setDraftIsOptional(pq.isOptional || false);
    setDraftCourseId(q.courseId || paper?.courseId || '');
    setDraftSubjectId(q.subjectId || paper?.subjectId || '');
    setDraftCognitiveLevel(q.cognitiveLevel || pq.cognitiveLevel || DEFAULT_COGNITIVE_LEVEL);
    setDraftChapterId(q.chapterId || pq.chapterId || '');
    setDraftTopicId(q.topicId || pq.topicId || '');
    setDraftCategoryId(q.categoryId || pq.categoryId || '');
    setDraftSubNumberingStyle(pq.subNumberingStyle || q.subNumberingStyle || '');

    // Load existing subquestions
    const children = paperQuestionsList
      .filter(childPq => childPq.parentId === pq.id)
      .sort((a, b) => a.orderIndex - b.orderIndex);

    const loadedSubqs: DraftSubquestion[] = children.map(childPq => {
      const childQ = questions.find(q => q.id === childPq.questionId);
      const childOpts = childQ?.options || [];
      return {
        id: childPq.id, // we use pqId as the list key
        questionId: childPq.questionId,
        pqId: childPq.id,
        type: childQ?.questionType || 'subjective',
        content: childQ?.content || '',
        options: childOpts.length > 0 ? [...childOpts] : ['', '', '', ''],
        marks: childPq.marks || 1,
        difficulty: childQ?.difficulty || 'medium',
        isOptional: childPq.isOptional || false,
        isExpanded: false,
        cognitiveLevel: childQ?.cognitiveLevel || childPq.cognitiveLevel || 'understand',
        subNumberingStyle: childPq.subNumberingStyle || childQ?.subNumberingStyle,
      };
    });
    setDraftSubquestions(loadedSubqs);

    setSelectedPQId(null);
  };


  const getCourse = (id?: string) => courses.find(c => c.id === id);
  const getSubject = (id?: string) => subjects.find(s => s.id === id);
  const getClass = (id?: string) => classes.find(c => c.id === id);

  const totalMarks = useMemo(() => {
    return paperQuestionsList
      .filter(pq => !pq.parentId && !pq.isOptional)
      .reduce((sum, pq) => sum + (pq.marks || 0), 0);
  }, [paperQuestionsList]);

  const exportPDF = async (bypassGuestGate = false) => {
    if (!bypassGuestGate && isGuestUser(user)) {
      setShowExportSignIn(true);
      return;
    }
    if (isExporting) return;
    setIsExporting(true);
    const exportStartTime = performance.now();

    let clonedCache: Node | null = null;
    const paperElement = document.getElementById('printable-paper');
    const editorCanvas = paperElement?.closest('.editor-canvas') as HTMLElement | null;
    const prevScrollTop = editorCanvas ? editorCanvas.scrollTop : 0;
    const prevTransform = paperElement ? paperElement.style.transform : '';

    try {
      if (!paperElement) throw new Error('Paper container not found');

      // Scroll editor canvas to top for accurate coordinate capturing
      if (editorCanvas) {
        editorCanvas.scrollTop = 0;
      }

      // 1. Wait for KaTeX/paper web fonts before rasterizing
      if (document.fonts?.ready) {
        await document.fonts.ready;
      }

      // 2. Ensure all images inside paper are completely loaded
      const imgElements = Array.from(paperElement.querySelectorAll('img'));
      await Promise.all(
        imgElements.map(img => {
          if (img.complete) return Promise.resolve();
          return new Promise<void>((resolve) => {
            img.onload = () => resolve();
            img.onerror = () => resolve();
          });
        })
      );

      // Temporarily add preview active class & reset any preview zoom transform so capture is unscaled 1:1
      paperElement.style.transform = 'none';
      paperElement.classList.add('preview-active');

      // Re-verify pagination on unscaled 1:1 DOM so sheet coordinates are pixel-exact
      const exportMetrics = layoutPaperPages(paperElement, breakMode, layoutParams.marginPx);

      // Lock explicit width & height on inline SVGs to prevent html2canvas collapse
      const lockedSvgs: { svg: SVGElement; prevW: string | null; prevH: string | null; prevStyleW: string; prevStyleH: string }[] = [];
      paperElement.querySelectorAll('svg').forEach((svg) => {
        const r = svg.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          lockedSvgs.push({
            svg,
            prevW: svg.getAttribute('width'),
            prevH: svg.getAttribute('height'),
            prevStyleW: svg.style.width,
            prevStyleH: svg.style.height,
          });
          svg.setAttribute('width', String(Math.round(r.width)));
          svg.setAttribute('height', String(Math.round(r.height)));
          svg.style.width = `${Math.round(r.width)}px`;
          svg.style.height = `${Math.round(r.height)}px`;
        }
      });

      // If a global SVG cache exists, clone into paperElement so all math SVGs resolve during html2canvas cloning
      const globalSvgCache = document.getElementById('MJX-SVG-global-cache');
      if (globalSvgCache && !paperElement.querySelector('#MJX-SVG-global-cache')) {
        clonedCache = globalSvgCache.cloneNode(true);
        paperElement.appendChild(clonedCache);
      }

      // 3. Dynamically load PDF libraries only when exporting so initial Editor load stays lean
      const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
        import('html2canvas'),
        import('jspdf'),
      ]);

      const pdf = new jsPDF('p', 'mm', 'a4');
      const pdfPageWidth = 210;
      const pdfPageHeight = 297;
      const previewSnapshots: PdfPreviewSnapshot[] = [];
      let captureScale = 2;

      try {
        if (!exportMetrics.hasOversizedBlock) {
          // 4A. Exact 1:1 WYSIWYG Sheet Capture: each discrete 794x1123 A4 sheet in the editor maps directly to 1 PDF page
          const totalExportHeight = Math.max(A4_HEIGHT_PX, exportMetrics.totalContainerHeightPx);
          paperElement.style.height = `${totalExportHeight}px`;
          paperElement.style.minHeight = `${totalExportHeight}px`;

          captureScale = Math.min(2.5, Math.max(1.25, Math.floor((24000 / totalExportHeight) * 100) / 100));

          const canvas = await html2canvas(paperElement, {
            scale: captureScale,
            useCORS: true,
            allowTaint: true,
            logging: false,
            backgroundColor: '#ffffff',
            width: A4_WIDTH_PX,
            height: totalExportHeight,
            windowWidth: A4_WIDTH_PX,
            windowHeight: totalExportHeight,
            scrollY: 0,
            scrollX: 0,
          });

          const pxScale = canvas.width / A4_WIDTH_PX;
          const sheetCanvasH = Math.round(A4_HEIGHT_PX * pxScale);

          for (let s = 0; s < exportMetrics.sheets.length; s++) {
            if (s > 0) pdf.addPage('a4', 'portrait');
            const srcY = Math.round(s * SHEET_STEP_PX * pxScale);
            const srcH = Math.min(sheetCanvasH, Math.max(1, canvas.height - srcY));

            const pageCanvas = document.createElement('canvas');
            pageCanvas.width = canvas.width;
            pageCanvas.height = sheetCanvasH;
            const ctx = pageCanvas.getContext('2d');
            if (ctx) {
              ctx.imageSmoothingEnabled = true;
              ctx.imageSmoothingQuality = 'high';
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(0, 0, pageCanvas.width, sheetCanvasH);
              ctx.drawImage(canvas, 0, srcY, canvas.width, srcH, 0, 0, canvas.width, srcH);

              const pageImgData = pageCanvas.toDataURL('image/png');
              pdf.addImage(pageImgData, 'PNG', 0, 0, pdfPageWidth, pdfPageHeight);

              const thumbW = 640;
              const thumbH = Math.round((pdfPageHeight / pdfPageWidth) * thumbW);
              const thumbCanvas = document.createElement('canvas');
              thumbCanvas.width = thumbW;
              thumbCanvas.height = thumbH;
              const tCtx = thumbCanvas.getContext('2d');
              if (tCtx) {
                tCtx.fillStyle = '#ffffff';
                tCtx.fillRect(0, 0, thumbW, thumbH);
                tCtx.drawImage(pageCanvas, 0, 0, thumbW, thumbH);
              }
              previewSnapshots.push({
                pageNum: s + 1,
                dataUrl: thumbCanvas.toDataURL('image/jpeg', 0.90),
                pixelW: pageCanvas.width,
                pixelH: sheetCanvasH,
              });
              thumbCanvas.width = 0;
              thumbCanvas.height = 0;
            }
            pageCanvas.width = 0;
            pageCanvas.height = 0;
          }
          canvas.width = 0;
          canvas.height = 0;
        } else {
          // 4B. Fallback for papers containing a single unbreakable element taller than 1 full A4 page:
          // capture unpushed continuous flow and slice via white-row scanner so zero text is lost.
          clearPaginationPushes(paperElement);
          paperElement.style.height = 'auto';
          paperElement.style.minHeight = `${A4_HEIGHT_PX}px`;

          const rawScrollHeight = Math.max(1, paperElement.scrollHeight);
          captureScale = Math.min(2.5, Math.max(1.25, Math.floor((24000 / rawScrollHeight) * 100) / 100));

          const canvas = await html2canvas(paperElement, {
            scale: captureScale,
            useCORS: true,
            allowTaint: true,
            logging: false,
            backgroundColor: '#ffffff',
            width: A4_WIDTH_PX,
            height: rawScrollHeight,
            windowWidth: A4_WIDTH_PX,
            windowHeight: rawScrollHeight,
            scrollY: 0,
            scrollX: 0,
          });

          const vMarginMm = Math.max(6, layoutParams.marginMm);
          const contentWidth = pdfPageWidth;
          const contentHeight = pdfPageHeight - vMarginMm * 2;
          const pageCanvasHeight = (canvas.width * contentHeight) / contentWidth;

          const fullCtx = canvas.getContext('2d', { willReadFrequently: true });
          const snapToWhiteRow = (targetY: number, minY: number): number => {
            if (!fullCtx) return Math.floor(targetY);
            const startY = Math.min(canvas.height - 1, Math.max(Math.floor(minY), Math.floor(targetY)));
            const scanMinY = Math.max(Math.floor(minY), startY - Math.round(280 * (captureScale / 2)));
            const scanH = startY - scanMinY + 1;
            if (scanH <= 1) return startY;
            const imgData = fullCtx.getImageData(0, scanMinY, canvas.width, scanH).data;
            const rowStride = canvas.width * 4;
            const stepX = Math.max(1, Math.floor(canvas.width / 320));
            let consecutiveWhite = 0;
            for (let r = scanH - 1; r >= 0; r--) {
              let white = true;
              const rowOffset = r * rowStride;
              for (let x = 0; x < canvas.width; x += stepX) {
                const idx = rowOffset + x * 4;
                if (imgData[idx] < 246 || imgData[idx + 1] < 246 || imgData[idx + 2] < 246) {
                  white = false;
                  break;
                }
              }
              if (white) {
                consecutiveWhite++;
                if (consecutiveWhite >= 3) return scanMinY + r + 1;
              } else {
                consecutiveWhite = 0;
              }
            }
            return startY;
          };

          let currentCanvasY = 0;
          let pageIndex = 0;
          while (currentCanvasY < canvas.height - 4) {
            if (pageIndex > 0) pdf.addPage('a4', 'portrait');
            pageIndex++;
            const remaining = canvas.height - currentCanvasY;
            const cutY = remaining <= pageCanvasHeight + 4
              ? canvas.height
              : snapToWhiteRow(currentCanvasY + pageCanvasHeight, currentCanvasY + 40);
            const sliceHeight = Math.max(1, cutY - currentCanvasY);

            const pageCanvas = document.createElement('canvas');
            pageCanvas.width = canvas.width;
            pageCanvas.height = sliceHeight;
            const ctx = pageCanvas.getContext('2d');
            if (ctx) {
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(0, 0, pageCanvas.width, sliceHeight);
              ctx.drawImage(canvas, 0, currentCanvasY, canvas.width, sliceHeight, 0, 0, pageCanvas.width, sliceHeight);
              const pageImgData = pageCanvas.toDataURL('image/png');
              const renderHeight = (sliceHeight * contentWidth) / canvas.width;
              pdf.addImage(pageImgData, 'PNG', 0, pageIndex === 1 ? 0 : vMarginMm, contentWidth, renderHeight);

              const thumbW = 640;
              const thumbH = Math.round((pdfPageHeight / pdfPageWidth) * thumbW);
              const thumbCanvas = document.createElement('canvas');
              thumbCanvas.width = thumbW;
              thumbCanvas.height = thumbH;
              const tCtx = thumbCanvas.getContext('2d');
              if (tCtx) {
                tCtx.fillStyle = '#ffffff';
                tCtx.fillRect(0, 0, thumbW, thumbH);
                const topOff = pageIndex === 1 ? 0 : (vMarginMm / pdfPageHeight) * thumbH;
                const drawH = (sliceHeight / pageCanvas.width) * thumbW;
                tCtx.drawImage(pageCanvas, 0, 0, pageCanvas.width, sliceHeight, 0, topOff, thumbW, drawH);
              }
              previewSnapshots.push({
                pageNum: pageIndex,
                dataUrl: thumbCanvas.toDataURL('image/jpeg', 0.90),
                pixelW: pageCanvas.width,
                pixelH: Math.round(pageCanvasHeight),
              });
              thumbCanvas.width = 0;
              thumbCanvas.height = 0;
            }
            pageCanvas.width = 0;
            pageCanvas.height = 0;
            currentCanvasY = cutY;
          }
          canvas.width = 0;
          canvas.height = 0;
        }
      } finally {
        lockedSvgs.forEach(({ svg, prevW, prevH, prevStyleW, prevStyleH }) => {
          if (prevW === null) svg.removeAttribute('width');
          else svg.setAttribute('width', prevW);
          if (prevH === null) svg.removeAttribute('height');
          else svg.setAttribute('height', prevH);
          svg.style.width = prevStyleW;
          svg.style.height = prevStyleH;
        });
      }

      const pdfBlob = pdf.output('blob');
      if (pdfBlobUrlRef.current) {
        URL.revokeObjectURL(pdfBlobUrlRef.current);
      }
      const blobUrl = URL.createObjectURL(pdfBlob);
      pdfBlobUrlRef.current = blobUrl;

      const filename = `${paper?.title || 'question-paper'}.pdf`;
      setPdfPreviewData({
        filename,
        blobUrl,
        pageCount: previewSnapshots.length || 1,
        blobSize: pdfBlob.size,
        renderMs: Math.round(performance.now() - exportStartTime),
        effectiveDpi: Math.round(96 * captureScale),
        scale: captureScale,
        snapshots: previewSnapshots,
      });
    } catch (err) {
      console.error('Print Error:', err);
      showToastMessage('Failed to generate PDF');
    } finally {
      if (editorCanvas) {
        editorCanvas.scrollTop = prevScrollTop;
      }
      if (clonedCache && paperElement && clonedCache.parentNode === paperElement) {
        paperElement.removeChild(clonedCache);
      }
      if (paperElement) {
        paperElement.classList.remove('preview-active');
        paperElement.style.transform = prevTransform;
        setPageMetrics(layoutPaperPages(paperElement, breakMode, layoutParams.marginPx));
      }
      setIsExporting(false);
    }
  };


  // Precompute sub-question trees once per paperQuestions/questions change so React.memo(SortableQuestion) holds
  const subTreeByParentId = useMemo(() => {
    const buildSubTree = (parentId: string): SubQuestionNode[] => {
      const children = childrenByParentId.get(parentId);
      if (!children || children.length === 0) return [];
      const nodes: SubQuestionNode[] = [];
      for (const pq of children) {
        const q = questionsById.get(pq.questionId);
        if (q) {
          nodes.push({ pq, question: q, children: buildSubTree(pq.id) });
        }
      }
      return nodes;
    };
    const map = new Map<string, SubQuestionNode[]>();
    for (const pq of paperQuestionsList) {
      if (!pq.parentId) {
        const subs = buildSubTree(pq.id);
        if (subs.length > 0) map.set(pq.id, subs);
      }
    }
    return map;
  }, [paperQuestionsList, childrenByParentId, questionsById]);

  const sortableActionsRef = useRef<SortableQuestionActions>({} as SortableQuestionActions);
  sortableActionsRef.current = {
    onSelect: (pqId) => { setSelectedPQId(pqId); setDraftType(null); },
    onRemove: (pqId, qId) => { void handleRemovePQ(pqId, qId); },
    onEdit: (pqId) => { handleEditQuestion(pqId); setIsConstructorOpen(true); setActiveView('add-question'); },
    onCopy: (pqId) => { void handleCopyQuestion(pqId); },
    onMoveUp: (pqId) => { void handleMoveTopLevelQuestion(pqId, 'up'); },
    onMoveDown: (pqId) => { void handleMoveTopLevelQuestion(pqId, 'down'); },
    onEditSection: (sec) => {
      const desc = paper?.headerConfig?.sectionDescriptions?.[sec] || '';
      setEditingSection({ oldName: sec, name: sec, description: desc });
    },
    onMoveSectionUp: (sec) => { void handleMoveSection(sec, 'up'); },
    onMoveSectionDown: (sec) => { void handleMoveSection(sec, 'down'); },
    onEditSubQuestion: (pqId) => { handleEditQuestion(pqId); setIsConstructorOpen(true); setActiveView('add-question'); },
    onCopySubQuestion: (pqId) => { void handleCopyQuestion(pqId); },
    onRemoveSubQuestion: (pqId, qId) => { void handleRemovePQ(pqId, qId); },
    onMoveSubQuestionUp: (pqId) => { void handleMoveSubQuestion(pqId, 'up'); },
    onMoveSubQuestionDown: (pqId) => { void handleMoveSubQuestion(pqId, 'down'); },
  };

  if (!paper) {
    if (loadingPaper) {
      return (
        <div className="editor-layout" style={{ alignItems: 'center', justifyContent: 'center', gap: 12 }}>
          <Loader2 size={28} className="spin" />
          <p style={{ color: 'var(--text-secondary)', fontSize: 14 }}>Loading paper...</p>
        </div>
      );
    }
    return (
      <div className="editor-layout" style={{ alignItems: 'center', justifyContent: 'center' }}>
        <p>Paper not found</p>
        <button className="btn btn-primary" onClick={() => navigate('/dashboard')}>Go to Dashboard</button>
      </div>
    );
  }

  const renderQuestionRange = (startIdx: number, endIdx: number) => {
    // Only render top-level questions (those without a parentId)
    const topLevel = paperQuestionsList.slice(startIdx, endIdx).filter(pq => !pq.parentId);
    const renderedSectionsInCurrentRange = new Set<string>();
    const isContinuous = Boolean(paper?.headerConfig?.continuousNumbering);
    let continuousCounter = 0;
    const sectionCounters = new Map<string, number>();

    return topLevel.map((pq, idx) => {
      const q = questionsById.get(pq.questionId);
      if (!q) return null;

      let showSectionHeader: string | undefined;

      // Ensure each section header only displays once per contiguous/first occurrence on canvas
      if (pq.section && !renderedSectionsInCurrentRange.has(pq.section)) {
        renderedSectionsInCurrentRange.add(pq.section);
        showSectionHeader = pq.section;
      }

      // Question number calculation in O(1): skip counting questions of type 'text' (passages/scenarios)
      let questionNumber = 1;
      if (q.questionType !== 'text') {
        if (isContinuous) {
          continuousCounter += 1;
          questionNumber = continuousCounter;
        } else {
          const nextSecCount = (sectionCounters.get(pq.section) || 0) + 1;
          sectionCounters.set(pq.section, nextSecCount);
          questionNumber = nextSecCount;
        }
      }

      const secIdx = showSectionHeader ? distinctSections.indexOf(showSectionHeader) : -1;
      const sectionNumber = secIdx !== -1 ? secIdx + 1 : 1;
      const sectionMarks = showSectionHeader ? (sectionTotalMarks[showSectionHeader] || 0) : 0;
      const canMoveSectionUp = secIdx > 0;
      const canMoveSectionDown = secIdx !== -1 && secIdx < distinctSections.length - 1;
      const sectionDescription = showSectionHeader && paper?.headerConfig?.sectionDescriptions
        ? paper.headerConfig.sectionDescriptions[showSectionHeader]
        : undefined;

      const subs = subTreeByParentId.get(pq.id);

      return (
        <SortableQuestion
          key={pq.id}
          paperQuestion={pq}
          question={q}
          isSelected={selectedPQId === pq.id}
          questionNumber={questionNumber}
          showSectionHeader={showSectionHeader}
          sectionNumber={sectionNumber}
          sectionMarks={sectionMarks}
          sectionDescription={sectionDescription}
          canMoveSectionUp={canMoveSectionUp}
          canMoveSectionDown={canMoveSectionDown}
          canMoveUp={idx > 0}
          canMoveDown={idx < topLevel.length - 1}
          subQuestions={subs}
          subQuestionNumberingStyle={paper?.headerConfig?.subQuestionNumberingStyle || 'letters_paren'}
          actionsRef={sortableActionsRef}
        />
      );
    });
  };

  const renderPaperHeader = () => (
    <div className="paper-header" style={{ position: 'relative', paddingBottom: 10, marginBottom: 4 }}>
      {paper.headerConfig?.logoUrl && (
        <>
          <Rnd
            size={{ width: paper.headerConfig.logoSize || 80, height: 'auto' }}
            position={paper.headerConfig.logoPos || { x: 20, y: 20 }}
            onDragStop={(_e, d) => { void handleUpdateHeaderConfig({ logoPos: { x: d.x, y: d.y } }); }}
            onResizeStop={(_e, _dir, ref) => {
              void handleUpdateHeaderConfig({ logoSize: parseInt(ref.style.width) });
            }}
            bounds="parent"
            className="no-print-handles"
          >
            <img
              src={paper.headerConfig.logoUrl}
              alt="Logo"
              style={{ width: '100%', height: 'auto', display: 'block' }}
            />
          </Rnd>
          <img
            className="logo-print-only"
            src={paper.headerConfig.logoUrl}
            alt="Logo"
            style={{
              position: 'absolute',
              left: `${paper.headerConfig.logoPos?.x || 20}px`,
              top: `${paper.headerConfig.logoPos?.y || 20}px`,
              width: `${paper.headerConfig.logoSize || 80}px`,
            }}
          />
        </>
      )}

      {(!paper.headerConfig?.visibleHeaderFields || paper.headerConfig.visibleHeaderFields.schoolName !== false) && (
        <h1 className="paper-school-name">
          {(paper.headerConfig?.schoolName !== undefined ? paper.headerConfig.schoolName : user?.schoolName) || 'Institution Name'}
        </h1>
      )}
      {(!paper.headerConfig?.visibleHeaderFields || paper.headerConfig.visibleHeaderFields.examTitle !== false) && (
        <h2 className="paper-exam-title">{paper.title}</h2>
      )}
      <div className="paper-info">
        {(!paper.headerConfig?.visibleHeaderFields || paper.headerConfig.visibleHeaderFields.course !== false) && (
          <span>Course: {getCourse(paper.courseId)?.name || '-'}</span>
        )}
        {(!paper.headerConfig?.visibleHeaderFields || paper.headerConfig.visibleHeaderFields.subject !== false) && (
          <span>Subject: {getSubject(paper.subjectId)?.name || '-'}</span>
        )}
        {(!paper.headerConfig?.visibleHeaderFields || paper.headerConfig.visibleHeaderFields.gradeClass !== false) && (
          <span>Class: {getClass(paper.classId)?.name || '-'}</span>
        )}
        {(!paper.headerConfig?.visibleHeaderFields || paper.headerConfig.visibleHeaderFields.date !== false) && paper.date && (
          <span>Date: {new Date(paper.date).toLocaleDateString()}</span>
        )}
        {(!paper.headerConfig?.visibleHeaderFields || paper.headerConfig.visibleHeaderFields.duration !== false) && paper.duration && (
          <span>Duration: {paper.duration} min</span>
        )}
        {(!paper.headerConfig?.visibleHeaderFields || paper.headerConfig.visibleHeaderFields.totalMarks !== false) && (
          <span>Total Marks: {totalMarks}</span>
        )}
      </div>
      {(!paper.headerConfig?.visibleHeaderFields || paper.headerConfig.visibleHeaderFields.instructions !== false) && paper.instructions && (
        <div className="paper-instructions">
          <strong>Instructions:</strong>
          <div className="paper-instructions-body" dangerouslySetInnerHTML={{ __html: preprocessMathHtml(paper.instructions) }} />
        </div>
      )}
    </div>
  );



  return (
    <div className="editor-layout">

      {/* TOP TOOLBAR */}
      <div className="editor-top-toolbar">
        <div className="toolbar-left">
          <button className="toolbar-icon-btn" onClick={() => navigate('/dashboard')} title="Back to Dashboard">
            <ArrowLeft size={18} />
          </button>
          <div className="toolbar-title-group">
            <h2 className="toolbar-paper-title">{paper.title}</h2>
            <span className="toolbar-paper-meta">
              {getCourse(paper.courseId)?.name || 'No Course'} • {getSubject(paper.subjectId)?.name || 'No Subject'} • {totalMarks} Marks{paper.duration ? ` • ${paper.duration} min` : ''}
            </span>
          </div>
        </div>
        <div className="toolbar-right">
          <button
            className={`toolbar-btn-outlined ${isQuestionBankOpen ? 'active' : ''}`}
            onClick={() => setIsQuestionBankOpen(!isQuestionBankOpen)}
            title="Shared & My Questions Bank"
          >
            <BookOpen size={14} /> Question Bank
          </button>

          <button
            className={`toolbar-btn-outlined ${showPaperSettings ? 'active' : ''}`}
            onClick={() => setShowPaperSettings(!showPaperSettings)}
            title="Paper Settings"
          >
            <Settings size={14} /> Paper Settings
          </button>
          <button
            className={`toolbar-btn-priority-secondary ${isConstructorOpen ? 'active' : ''}`}
            onClick={() => { setIsConstructorOpen(true); setActiveView('tree'); }}
            title="Edit and organize paper questions"
          >
            <Layers size={14} />
            <span>Edit/View Questions</span>
          </button>
          <button
            className="toolbar-btn-priority-export"
            onClick={() => void exportPDF(false)}
            disabled={isExporting}
            title="Export as print-ready PDF"
          >
            {isExporting ? <Loader2 size={14} className="spin" /> : <Printer size={14} />}
            <span>{isExporting ? 'Rendering Preview...' : 'Export PDF'}</span>
            {!isExporting}
          </button>
        </div>
      </div>

      <style>
        {`
          #printable-paper {
            --font-serif: ${paper.headerConfig?.fontFamily || "'Noto Serif', serif"};
            --spacing-section-top: ${paper.headerConfig?.spacing?.sectionTop ?? 14}px;
            --spacing-section-desc-gap: ${paper.headerConfig?.spacing?.sectionDescGap ?? 2}px;
            --spacing-section-bottom: ${paper.headerConfig?.spacing?.sectionBottom ?? 8}px;
            --spacing-question-gap: ${layoutT !== 0 ? layoutParams.qGap.toFixed(2) : (paper.headerConfig?.spacing?.questionGap ?? 14)}px;
            --spacing-subq-gap: ${layoutT !== 0 ? layoutParams.subGap.toFixed(2) : (paper.headerConfig?.spacing?.subQuestionGap ?? 7)}px;
            --paper-line-height: ${layoutT > 0.75 ? layoutParams.lineHeight.toFixed(3) : Math.min(2.4, Math.max(1.2, paper.headerConfig?.spacing?.lineHeight ?? 1.45))};
            --pf-page-margin: ${layoutParams.marginMm.toFixed(2)}mm;
            --pf-body-font-px: ${(baseBodyFontPx * layoutParams.fontScale).toFixed(2)}px;
            --pf-img-max-h: ${layoutT > 0.5 ? `${layoutParams.imgMaxH.toFixed(0)}px` : `${Math.max(240, Math.floor(A4_HEIGHT_PX - layoutParams.marginPx * 2 - 48))}px`};
          }
          #printable-paper .paper-page {
            padding: var(--pf-page-margin) !important;
          }
          #printable-paper .q-text img, #printable-paper .q-option img, #printable-paper .q-option-body img {
            max-height: var(--pf-img-max-h) !important;
            max-width: 100% !important;
          }
          ${layoutT > 0.5 ? `
          #printable-paper .q-text img, #printable-paper .q-option img, #printable-paper .q-option-body img {
            width: auto !important;
          }
          ` : ''}
          
          #printable-paper .clean-question, #printable-paper .q-number {
            font-size: var(--pf-body-font-px) !important;
            line-height: var(--paper-line-height) !important;
          }
          #printable-paper .katex {
            font-size: ${((paper.headerConfig?.equationFontSize || 17) * layoutParams.fontScale).toFixed(2)}px !important;
          }
          #printable-paper .clean-question *:not(.katex):not(.katex *) {
            line-height: inherit;
          }
          #printable-paper .q-text, #printable-paper .q-text p, #printable-paper .q-text div {
            line-height: var(--paper-line-height) !important;
          }
          #printable-paper .marks-inline, #printable-paper .q-options {
            font-size: ${Math.max(10, Math.round(baseBodyFontPx * layoutParams.fontScale) - 0.5)}px !important;
            line-height: var(--paper-line-height) !important;
          }
          #printable-paper .section-title {
            font-size: ${paper.headerConfig?.sectionTitleFontSize || (paper.headerConfig?.fontSize ? paper.headerConfig.fontSize + 2 : 16)}px !important;
          }
          #printable-paper .paper-school-name {
            font-size: ${paper.headerConfig?.schoolNameFontSize || (paper.headerConfig?.fontSize ? paper.headerConfig.fontSize + 10 : 24)}px !important;
          }
          #printable-paper .paper-exam-title {
            font-size: ${paper.headerConfig?.titleFontSize || (paper.headerConfig?.fontSize ? paper.headerConfig.fontSize + 2 : 16)}px !important;
          }
          #printable-paper .paper-info {
            font-size: ${paper.headerConfig?.infoFontSize || Math.max(10, (paper.headerConfig?.fontSize || 14) - 1)}px !important;
          }
          #printable-paper .paper-instructions {
            font-size: ${paper.headerConfig?.instructionsFontSize || Math.max(10, (paper.headerConfig?.fontSize || 14) - 1)}px !important;
            overflow-wrap: break-word !important;
            word-break: break-word !important;
            box-sizing: border-box !important;
            max-width: 100% !important;
          }
          #printable-paper .section-divider {
            margin-top: var(--spacing-section-top) !important;
            margin-bottom: var(--spacing-section-bottom) !important;
            gap: var(--spacing-section-desc-gap) !important;
          }
          #printable-paper .section-divider > span, #printable-paper .section-divider-top > span {
            font-size: ${paper.headerConfig?.sectionTitleFontSize || (paper.headerConfig?.fontSize ? paper.headerConfig.fontSize + 1 : 15)}px !important;
          }
          #printable-paper .section-description-text {
            padding-top: var(--spacing-section-desc-gap) !important;
            padding-bottom: 2px !important;
            line-height: var(--paper-line-height) !important;
          }
          #printable-paper .rendered-question-item {
            margin-bottom: var(--spacing-question-gap) !important;
          }
          #printable-paper .sub-questions {
            margin-top: var(--spacing-subq-gap) !important;
          }
          #printable-paper .sub-questions .q-row + .q-row {
            margin-top: var(--spacing-subq-gap) !important;
          }
        `}
      </style>

      {/* PAPER DETAILS & PRINT RIBBON BAR */}
      <div className="paper-ribbon-bar">
        <div className="paper-ribbon-title">
          <Eye size={13} />
          <span>Show on Print:</span>
        </div>
        <div className="paper-ribbon-items">
          {HEADER_FIELD_CONFIG.map(({ key, label }) => {
            const isVisible = paper.headerConfig?.visibleHeaderFields?.[key] !== false;
            return (
              <button
                key={key}
                type="button"
                className={`ribbon-chip ${isVisible ? 'active' : ''}`}
                onClick={() => {
                  handleUpdateHeaderConfig({
                    visibleHeaderFields: {
                      ...(paper.headerConfig?.visibleHeaderFields || {}),
                      [key]: !isVisible,
                    },
                  });
                }}
                title={`${isVisible ? 'Hide' : 'Show'} ${label} on print/PDF`}
              >
                <span className="ribbon-chip-icon">
                  {isVisible ? <Check size={10} strokeWidth={2.8} /> : <span className="ribbon-chip-dot" />}
                </span>
                <span>{label}</span>
              </button>
            );
          })}
        </div>
        <div className="paper-ribbon-subq-style">
          <button
            type="button"
            className="ribbon-chip active"
            onClick={() => setShowPaperSettings(true)}
            title="Configure Page Fit & Page Break Mode in Paper Settings"
          >
            <span>
              {pageMetrics.totalPages} {pageMetrics.totalPages === 1 ? 'Page' : 'Pages'} (A4) •{' '}
              {breakMode === 'intact' ? 'Keep Intact' : breakMode === 'subsplit' ? 'Sub-Split' : 'Overflow'}
            </span>
          </button>
        </div>
      </div>

      {/* QUESTION BANK DRAWER - SLIDES FROM LEFT (NO BLUR OVERLAY, REAL-TIME VISIBILITY) */}
      {isQuestionBankOpen && (
        <div className="drawer-panel drawer-left" onClick={(e) => e.stopPropagation()}>
          <Suspense fallback={<div style={{ padding: 24, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Loader2 size={20} className="spin" /></div>}>
          <QuestionBankSidebar
            isOpen={isQuestionBankOpen}
            onClose={() => setIsQuestionBankOpen(false)}
            sharedQuestions={sharedQuestions}
            myQuestions={questions}
            paperSubjectName={getSubject(paper.subjectId)?.name}
            paperClassName={getClass(paper.classId)?.name}
            sections={sections}
            onInsertSharedQuestion={async (sq, targetSec, parentQId, isOpt) => {
              const sec = targetSec || draftSection || sections[0]?.title || 'Section A';
              await importSharedQuestionToPaper(paper.id, sq, sec, 1, parentQId, isOpt);
              showToastMessage(parentQId ? 'Added as subquestion!' : 'Question added to paper!');
            }}
            onInsertMyQuestion={async (mq, targetSec, parentQId, isOpt) => {
              const sec = targetSec || draftSection || sections[0]?.title || 'Section A';
              await createAndAddQuestion(
                paper.id,
                mq.content,
                mq.questionType,
                mq.options,
                sec,
                parentQId,
                1,
                undefined,
                paper.subjectId,
                paper.classId,
                mq.difficulty || 'medium',
                undefined,
                undefined,
                undefined,
                isOpt
              );
              showToastMessage(parentQId ? 'Added as subquestion!' : 'Question added to paper!');
            }}
            onInsertQuestionSet={async (parentQ, selectedSubqIds, isShared) => {
              if (!paper) return;
              const sec = draftSection || sections[0]?.title || 'Section A';
              const subqs = parentQ.subquestions || [];
              const selectedSubqs = subqs.filter(sq => selectedSubqIds.includes(sq.id));
              const totalSelectedMarks = selectedSubqs.reduce((acc, s) => acc + (s.marks || 1), 0);

              let parentPqId = '';
              if (isShared) {
                parentPqId = await importSharedQuestionToPaper(
                  paper.id,
                  { ...(parentQ as any), marks: totalSelectedMarks },
                  sec,
                  totalSelectedMarks
                );
              } else {
                const myQ = parentQ as Question;
                parentPqId = await createAndAddQuestion(
                  paper.id,
                  myQ.content,
                  myQ.questionType,
                  myQ.options,
                  sec,
                  undefined,
                  totalSelectedMarks,
                  paper.courseId,
                  paper.subjectId,
                  paper.classId,
                  myQ.difficulty || 'medium',
                  myQ.explanation,
                  myQ.imageUrl,
                  myQ.typeHeader,
                  false,
                  undefined,
                  'ORIGINAL',
                  {
                    courseId: myQ.courseId,
                    subjectId: myQ.subjectId,
                    classId: myQ.classId,
                    chapterId: myQ.chapterId,
                    topicId: myQ.topicId,
                    categoryId: myQ.categoryId,
                    cognitiveLevel: myQ.cognitiveLevel,
                  }
                );
              }

              for (const sq of selectedSubqs) {
                await createAndAddQuestion(
                  paper.id,
                  sq.content,
                  sq.questionType || 'subjective',
                  sq.options,
                  sec,
                  parentPqId,
                  sq.marks || 1,
                  paper.courseId,
                  paper.subjectId,
                  paper.classId,
                  sq.difficulty || 'medium',
                  sq.explanation,
                  undefined,
                  undefined,
                  false,
                  undefined,
                  isShared ? 'SHARED' : 'ORIGINAL',
                  {
                    cognitiveLevel: sq.cognitiveLevel,
                  }
                );
              }

              showToastMessage(`Question and ${selectedSubqs.length} subquestions added to paper!`);
            }}
            onInsertStandaloneSubquestion={async (subq, isShared) => {
              if (!paper) return;
              const sec = draftSection || sections[0]?.title || 'Section A';

              await createAndAddQuestion(
                paper.id,
                subq.content,
                subq.questionType || 'subjective',
                subq.options,
                sec,
                undefined,
                subq.marks || 1,
                paper.courseId,
                paper.subjectId,
                paper.classId,
                subq.difficulty || 'medium',
                subq.explanation,
                undefined,
                undefined,
                false,
                undefined,
                isShared ? 'SHARED' : 'ORIGINAL',
                {
                  cognitiveLevel: subq.cognitiveLevel,
                }
              );

              showToastMessage('Question Inserted');
            }}
            onViewQuestion={(q) => setViewingQuestion(q)}
          />
          </Suspense>
        </div>
      )}

      {/* CENTER - Clean HTML Paper (WYSIWYG Multi-Sheet A4) */}
      <div className="editor-canvas" ref={editorCanvasRef}>
        <div
          className="paper-zoom-sizer"
          style={{
            width: Math.ceil(A4_WIDTH_PX * (previewZoom / 100)),
            height: Math.ceil(pageMetrics.totalContainerHeightPx * (previewZoom / 100)),
          }}
        >
          <div
            className="paper-container"
            ref={paperRef}
            id="printable-paper"
            data-mcq-cols={String(layoutParams.mcqCols)}
            onMouseDown={handlePaperImageMouseDown}
            style={{
              height: pageMetrics.totalContainerHeightPx,
              minHeight: pageMetrics.totalContainerHeightPx,
              fontSize: paper.headerConfig?.fontSize ? `${paper.headerConfig.fontSize}px` : undefined,
              fontFamily: paper.headerConfig?.fontFamily ? paper.headerConfig.fontFamily : undefined,
              transform: previewZoom !== 100 ? `scale(${previewZoom / 100})` : undefined,
              transformOrigin: 'top center',
              transition: 'transform 0.15s ease',
            }}
          >
            {/* Discrete A4 Sheets Backdrop + Visual Page Breaks */}
            <div className="paper-sheets-backdrop" aria-hidden="true">
              {pageMetrics.sheets.map((sheet, idx) => {
                const isNonFinal = idx < pageMetrics.sheets.length - 1;
                return (
                  <React.Fragment key={sheet.pageNum}>
                    <div className="a4-sheet-card" style={{ top: sheet.topPx }}>
                      {showMarginGuides && (
                        <div className="paper-margin-guide no-print">
                          <span className="paper-margin-guide-tag">
                            Page {sheet.pageNum} • Margin: {layoutParams.marginMm.toFixed(1)}mm
                          </span>
                        </div>
                      )}
                      {showDeadSpace && sheet.deadSpaceMm >= 6 && (isNonFinal || sheet.deadSpaceMm >= 14) && (
                        <div
                          className="paper-dead-space-overlay no-print"
                          style={{
                            position: 'absolute',
                            left: layoutParams.marginPx,
                            right: layoutParams.marginPx,
                            bottom: layoutParams.marginPx,
                            height: Math.max(24, Math.round(sheet.deadSpacePx - 4)),
                          }}
                        >
                          <span className="paper-dead-space-badge">
                            {isNonFinal ? 'Page-Break Dead Space' : 'Trailing Free Space'}: {sheet.deadSpaceMm.toFixed(1)} mm
                          </span>
                        </div>
                      )}
                      <span className="a4-sheet-page-badge no-print">
                        Page {sheet.pageNum} of {pageMetrics.totalPages}
                      </span>
                    </div>

                    {isNonFinal && (
                      <div
                        className="page-break-gap-banner no-print"
                        style={{ top: sheet.topPx + A4_HEIGHT_PX, height: SHEET_GAP_PX }}
                      >
                        <div className="page-break-gap-line" />
                        <span className="page-break-gap-pill">
                          Page {sheet.pageNum} End • Page Break • Page {sheet.pageNum + 1} Start
                        </span>
                        <div className="page-break-gap-line" />
                      </div>
                    )}
                  </React.Fragment>
                );
              })}
            </div>

            {sections.length === 0 ? (
              <div className="paper-page last-page" style={{ position: 'relative' }}>
                {renderPaperHeader()}
                {loadingQuestions ? (
                  <div className="empty-paper" style={{ border: 'none' }}>
                    <Loader2 size={24} className="spin" style={{ color: 'var(--text-secondary)', marginBottom: 10 }} />
                    <p style={{ color: 'var(--text-secondary)', fontSize: 14 }}>Loading questions...</p>
                  </div>
                ) : (
                  <div className="empty-paper">
                    <div className="empty-paper-icon">
                      <Plus size={28} />
                    </div>
                    <h3>No questions yet</h3>
                    <p>Click "Add Question" in the toolbar to get started</p>
                    <button className="btn btn-primary" onClick={() => { setIsConstructorOpen(true); setActiveView('tree'); }} style={{ marginTop: 16 }}>
                      <Plus size={14} style={{ marginRight: 6 }} />
                      Add Question
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="paper-page last-page" style={{ position: 'relative' }}>
                {renderPaperHeader()}
                <div className="paper-questions-list">
                  <DndContext
                    sensors={sensors}
                    collisionDetection={closestCenter}
                    onDragStart={() => { isSortingDragRef.current = true; }}
                    onDragCancel={() => { isSortingDragRef.current = false; recomputePagination(); }}
                    onDragEnd={handleDragEnd}
                  >
                    <SortableContext
                      items={paperQuestionsList.map(pq => pq.id)}
                      strategy={verticalListSortingStrategy}
                    >
                      {renderQuestionRange(0, paperQuestionsList.length)}
                    </SortableContext>
                  </DndContext>
                </div>
              </div>
            )}
            <div className="print-footer">Created using QuestForma</div>
            <div className="print-spacer" />
          </div>
        </div>

        {/* Inline image drag, alignment, resize & crop overlay (outside printable-paper so it works on paper & in modals without printing) */}
        {editingImage && imageOverlayRect && !showMathDialog && !showCropModal && (
          <div className="hide-on-print">
            {/* Draggable Selection Surface & Border Box */}
            <div
              className="image-drag-surface"
              onMouseDown={(e) => startImageDrag(e)}
              title="Drag to move image"
              style={{
                position: 'fixed',
                top: imageOverlayRect.top,
                left: imageOverlayRect.left,
                width: imageOverlayRect.width,
                height: imageOverlayRect.height,
                border: '2px solid var(--accent, #f97316)',
                cursor: 'grab',
                zIndex: 11200,
                boxSizing: 'border-box',
                borderRadius: 2,
                opacity: (imageOverlayRect.top > imageOverlayRect.clipBottom || imageOverlayRect.top + imageOverlayRect.height < imageOverlayRect.clipTop) ? 0 : 1,
                pointerEvents: (imageOverlayRect.top > imageOverlayRect.clipBottom || imageOverlayRect.top + imageOverlayRect.height < imageOverlayRect.clipTop) ? 'none' : 'auto',
              }}
            />

            {/* Corner resize handles */}
            {['nw', 'ne', 'sw', 'se'].map(corner => {
              const isRight = corner.includes('e');
              const isBottom = corner.includes('s');
              const top = isBottom ? imageOverlayRect.top + imageOverlayRect.height - 5 : imageOverlayRect.top - 5;
              const left = isRight ? imageOverlayRect.left + imageOverlayRect.width - 5 : imageOverlayRect.left - 5;

              if (top < imageOverlayRect.clipTop || top > imageOverlayRect.clipBottom || left < imageOverlayRect.clipLeft || left > imageOverlayRect.clipRight) {
                return null;
              }

              return (
                <div
                  key={corner}
                  className="rnd-handle"
                  onMouseDown={startResize}
                  style={{
                    position: 'fixed',
                    top,
                    left,
                    width: 11,
                    height: 11,
                    background: 'var(--accent, #f97316)',
                    border: '2px solid white',
                    borderRadius: 2,
                    cursor: (corner === 'nw' || corner === 'se') ? 'nwse-resize' : 'nesw-resize',
                    zIndex: 11202,
                    boxShadow: '0 1px 3px rgba(0,0,0,0.3)',
                  }}
                />
              );
            })}

            {/* Floating Image Action Toolbar (Drag handle, Left/Center/Right align, Crop) */}
            <div
              className="image-overlay-toolbar crop-btn"
              style={{
                position: 'fixed',
                top: Math.max(imageOverlayRect.clipTop + 6, imageOverlayRect.top - 34 < imageOverlayRect.clipTop ? imageOverlayRect.top + 6 : imageOverlayRect.top - 34),
                left: Math.max(imageOverlayRect.clipLeft + 6, Math.min(imageOverlayRect.clipRight - 220, imageOverlayRect.left)),
                background: 'white',
                border: '1px solid #cbd5e1',
                borderRadius: 6,
                padding: '3px 6px',
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
                zIndex: 11203,
                opacity: (imageOverlayRect.top > imageOverlayRect.clipBottom || imageOverlayRect.top + imageOverlayRect.height < imageOverlayRect.clipTop) ? 0 : 1,
                pointerEvents: (imageOverlayRect.top > imageOverlayRect.clipBottom || imageOverlayRect.top + imageOverlayRect.height < imageOverlayRect.clipTop) ? 'none' : 'auto',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <span
                onMouseDown={(e) => startImageDrag(e)}
                title="Drag to reposition image"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 3,
                  fontSize: 11,
                  fontWeight: 600,
                  color: '#334155',
                  padding: '2px 6px',
                  borderRadius: 4,
                  background: '#f1f5f9',
                  cursor: 'grab',
                  userSelect: 'none',
                }}
              >
                <Move size={12} /> Drag
              </span>
              <button
                type="button"
                onClick={() => alignSelectedImage('left')}
                title="Align Image Left"
                style={{ fontSize: 11, padding: '2px 6px', borderRadius: 4, background: 'transparent', color: '#475569', border: '1px solid #e2e8f0' }}
              >
                Left
              </button>
              <button
                type="button"
                onClick={() => alignSelectedImage('center')}
                title="Center Image"
                style={{ fontSize: 11, padding: '2px 6px', borderRadius: 4, background: 'transparent', color: '#475569', border: '1px solid #e2e8f0' }}
              >
                Center
              </button>
              <button
                type="button"
                onClick={() => alignSelectedImage('right')}
                title="Align Image Right"
                style={{ fontSize: 11, padding: '2px 6px', borderRadius: 4, background: 'transparent', color: '#475569', border: '1px solid #e2e8f0' }}
              >
                Right
              </button>
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); setShowCropModal(true); }}
                title="Crop Image"
                style={{ fontSize: 11, fontWeight: 600, padding: '2px 7px', borderRadius: 4, background: '#fff7ed', color: '#ea580c', border: '1px solid #fed7aa' }}
              >
                ✂ Crop
              </button>
            </div>
          </div>
        )}

        {/* Crop modal — only shown when user clicks Crop */}
        {showCropModal && editingImage && (
          <div className="modal-overlay" style={{ zIndex: 13000 }}>
            <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 600, padding: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <h3 style={{ margin: 0, fontSize: 16 }}>Crop Image</h3>
                <button className="modal-close-btn" onClick={() => { setShowCropModal(false); setCrop(undefined); setCompletedCrop(undefined); }} title="Close">
                  <X size={18} />
                </button>
              </div>
              <div style={{ maxHeight: '65vh', overflow: 'auto', background: '#f9fafb', borderRadius: 8, display: 'flex', justifyContent: 'center' }}>
                <ReactCrop
                  crop={crop}
                  onChange={(c) => setCrop(c)}
                  onComplete={(c) => setCompletedCrop(c)}
                >
                  <img
                    ref={imgRef}
                    src={editingImage.imgElement.src}
                    alt="Crop preview"
                    style={{ maxWidth: '100%', maxHeight: '60vh', objectFit: 'contain', display: 'block' }}
                  />
                </ReactCrop>
              </div>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 }}>
                <button className="btn btn-secondary" onClick={() => { setShowCropModal(false); setCrop(undefined); setCompletedCrop(undefined); }}>Cancel</button>
                <button className="btn btn-primary" onClick={async () => {
                  if (completedCrop && completedCrop.width > 0 && completedCrop.height > 0 && imgRef.current) {
                    const croppedSrc = await getCroppedImg(imgRef.current, completedCrop);
                    await applyImageEdit(croppedSrc, completedCrop.width);
                  }
                  setShowCropModal(false);
                  setCrop(undefined);
                  setCompletedCrop(undefined);
                }}>Apply Crop</button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* TEST PAPER CONSTRUCTOR MODAL */}
      {isConstructorOpen && (
        <div className="modal-overlay">
          <div className="modal question-editor-modal" style={{ maxWidth: '780px', height: '85vh', display: 'flex', flexDirection: 'column' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
              <div>
                <h2 className="modal-title">Test Paper Constructor</h2>
                <p style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                  Configure sections, questions, and nested subquestions
                </p>
              </div>
              <button className="modal-close-btn" onClick={() => { setIsConstructorOpen(false); handleCancelDraft(); }}>
                <X size={18} />
              </button>
            </div>

            {sections.length > 0 && (
              <div style={{ display: 'flex', gap: 10, padding: '10px 20px', borderBottom: '1px solid var(--border-color)', backgroundColor: 'var(--bg-secondary)', flexShrink: 0, alignItems: 'center', flexWrap: 'wrap' }}>
                <button className={`btn ${activeView === 'tree' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setActiveView('tree')} style={{ padding: '6px 12px', fontSize: 12, display: 'flex', alignItems: 'center' }}>
                  <Layers size={14} style={{ marginRight: 6 }} /> Tree View
                </button>

                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, marginLeft: 6 }}>
                  <span style={{ color: 'var(--text-secondary)', fontWeight: 500 }}>Sub-questions:</span>
                  <select
                    className="property-input"
                    style={{ padding: '4px 8px', fontSize: 12, width: 'auto' }}
                    value={paper?.headerConfig?.subQuestionNumberingStyle || 'letters_paren'}
                    onChange={(e) => {
                      handleUpdateHeaderConfig({
                        subQuestionNumberingStyle: e.target.value as SubQuestionNumberingStyle,
                      });
                    }}
                    title="Default sub-question numbering format for the paper"
                  >
                    <option value="letters_paren">(a), (b), (c)</option>
                    <option value="roman_paren">(i), (ii), (iii)</option>
                    <option value="numbers_paren">1), 2), 3)</option>
                    <option value="numbers_paren_both">(1), (2), (3)</option>
                    <option value="letters_dot">a., b., c.</option>
                    <option value="roman_dot">i., ii., iii.</option>
                    <option value="letters_upper_paren">(A), (B), (C)</option>
                    <option value="letters_upper_dot">A., B., C.</option>
                  </select>
                </div>

                <div style={{ flex: 1 }} />

                <button className={`btn ${activeView === 'add-question' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => {
                  if (sections.length > 0 && !draftSection) setDraftSection(sections[0].id);
                  if (!draftType) setDraftType('subjective');
                  setEditingQuestionId(null);
                  setEditingPQId(null);
                  setDraftContent('');
                  setDraftOptions(['', '', '', '']);
                  setDraftSubquestions([]);
                  setDraftCourseId(paper?.courseId || '');
                  setDraftSubjectId(paper?.subjectId || '');
                  setDraftCognitiveLevel(DEFAULT_COGNITIVE_LEVEL);
                  setDraftChapterId('');
                  setDraftTopicId('');
                  setDraftCategoryId('');
                  setDraftSubNumberingStyle('');
                  setQParentId('');
                  setActiveView('add-question');
                }} style={{ padding: '6px 12px', fontSize: 12, display: 'flex', alignItems: 'center' }}>
                  <Plus size={14} style={{ marginRight: 6 }} /> Add Question
                </button>
              </div>
            )}

            <div className="modal-content" style={{ flex: 1, overflowY: 'auto', padding: '20px' }}>
              {sections.length === 0 && activeView === 'tree' && (
                <div style={{ textAlign: 'center', padding: '40px 20px' }}>
                  <h3 style={{ marginBottom: 10 }}>No questions added yet</h3>
                  <p style={{ color: 'var(--text-secondary)', marginBottom: 30 }}>Get started by adding a section or your first question.</p>
                  <div style={{ display: 'flex', gap: 15, justifyContent: 'center' }}>

                    <button className="btn btn-primary" onClick={() => {
                      setActiveView('add-question');
                      setDraftType('subjective');
                    }} style={{ padding: '15px 25px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
                      <Plus size={24} />
                      <span>Add Question</span>
                    </button>
                  </div>
                </div>
              )}

              {activeView === 'tree' && sections.length > 0 && (
                <div style={{ marginBottom: 15, display: 'flex', justifyContent: 'flex-end', padding: '0 20px' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 14 }}>
                    <input
                      type="checkbox"
                      checked={paper?.headerConfig?.continuousNumbering || false}
                      onChange={(e) => {
                        if (paper) {
                          updateQuestionPaper(paper.id, {
                            headerConfig: { ...paper.headerConfig, continuousNumbering: e.target.checked }
                          });
                        }
                      }}
                    />
                    Continuous numbering across sections
                  </label>
                </div>
              )}
              {activeView === 'tree' && sections.length > 0 && (
                <div className="tree-view">
                  {sections.map(sec => {
                    const sectionQCount = sec.questions.length;
                    const sectionTotalM = sec.questions.reduce((sum: number, q: any) => sum + (q.marks || 0), 0);

                    return (
                      <div key={sec.id} className="tree-section">
                        <div className="tree-section-header">
                          <div className="tree-section-icon">
                            <Layers size={16} />
                          </div>
                          <div className="tree-section-info">
                            <div className="tree-section-title">{sec.title || 'No Section'}</div>
                            <div className="tree-section-stats">
                              <span className="tree-section-stat">{sectionQCount} question{sectionQCount !== 1 ? 's' : ''}</span>
                              <span className="tree-section-stat">•</span>
                              <span className="tree-section-stat">{sectionTotalM} marks</span>
                            </div>
                          </div>

                        </div>

                        <div className="tree-section-body">
                          {sec.questions.length === 0 ? (
                            <div className="tree-empty-section">No questions in this section yet</div>
                          ) : (
                            sec.questions.map((q: any, i: number) => {
                              const renderTreeNode = (node: any, depth: number, idx: number): React.ReactNode => {
                                const isExp = expandedNodes[node.id] !== false; // default expanded
                                const hasChildren = node.children && node.children.length > 0;
                                const numLabel = depth === 0 ? `Q${idx + 1}` : '↳';
                                const depthStr = String(Math.min(depth, 3));

                                return (
                                  <div key={node.id} className="tree-node">
                                    {depth > 0 && <div className="tree-node-branch" />}

                                    <div className="tree-node-card" data-depth={depthStr}>
                                      <button
                                        className={`tree-node-toggle ${!hasChildren ? 'invisible' : ''}`}
                                        onClick={() => toggleExpand(node.id)}
                                      >
                                        {isExp ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                                      </button>

                                      <div className="tree-node-badge" data-depth={depthStr}>
                                        {numLabel}
                                      </div>

                                      <div className="tree-node-content">
                                        <div className="tree-node-text" dangerouslySetInnerHTML={{ __html: preprocessMathHtml(node.text || '<em>Empty</em>') }} />
                                        <div className="tree-node-meta">
                                          <span className="tree-node-pill marks">
                                            <strong>{node.marks}</strong> marks
                                          </span>
                                          <span className="tree-node-pill type">{node.type}</span>
                                          {hasChildren && (
                                            <span className="tree-node-pill children-count">
                                              {node.children.length} sub-Q{node.children.length > 1 ? 's' : ''}
                                            </span>
                                          )}
                                        </div>
                                      </div>

                                      <div className="tree-node-actions">
                                        <button className="tree-act-btn sub" onClick={() => {
                                          setDraftSection(sec.id);
                                          setQParentId(node.id);
                                          setEditingQuestionId(null);
                                          setEditingPQId(null);
                                          setDraftType('subjective');
                                          setDraftContent('');
                                          setDraftOptions(['', '', '', '']);
                                          setDraftCourseId(paper?.courseId || '');
                                          setDraftSubjectId(paper?.subjectId || '');
                                          setDraftCognitiveLevel(DEFAULT_COGNITIVE_LEVEL);
                                          setDraftChapterId('');
                                          setDraftTopicId('');
                                          setDraftCategoryId('');
                                          setActiveView('add-question');
                                        }}>
                                          <GitFork size={12} style={{ transform: 'rotate(90deg)' }} /> Sub
                                        </button>
                                        <div className="tree-act-divider" />
                                        <button className="tree-act-icon" onClick={() => { handleEditQuestion(node.id); setActiveView('add-question'); }} title="Edit">
                                          <Pencil size={13} />
                                        </button>
                                        <button className="tree-act-icon" onClick={() => { void handleCopyQuestion(node.id); }} title="Copy">
                                          <Copy size={13} />
                                        </button>
                                        <button className="tree-act-icon danger" onClick={() => handleRemovePQ(node.id, node.questionId)} title="Delete">
                                          <Trash2 size={13} />
                                        </button>
                                      </div>
                                    </div>

                                    {hasChildren && isExp && (
                                      <div className="tree-children">
                                        {node.children.map((child: any, cidx: number) =>
                                          renderTreeNode(child, depth + 1, cidx)
                                        )}
                                      </div>
                                    )}
                                  </div>
                                );
                              };
                              return renderTreeNode(q, 0, i);
                            })
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {activeView === 'add-question' && draftType && (
                <div style={{ width: '100%' }}>
                  <div style={{ display: 'flex', gap: 12, marginBottom: 15 }}>
                    <div className="property-field" style={{ flex: 1 }}>
                      <label className="property-label">Target Section</label>
                      {isAddingNewSection ? (
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                          <input
                            type="text"
                            className="property-input"
                            autoFocus
                            placeholder="New Section Name"
                            value={newSectionName}
                            onChange={e => setNewSectionName(e.target.value)}
                            onKeyDown={e => {
                              if (e.key === 'Enter') {
                                if (newSectionName.trim()) {
                                  const title = newSectionName.trim();
                                  handleUpdateHeaderConfig({ customSections: [...(paper?.headerConfig?.customSections || []), title] });
                                  setDraftSection(title);
                                  setQParentId('');
                                }
                                setIsAddingNewSection(false);
                                setNewSectionName('');
                              } else if (e.key === 'Escape') {
                                setIsAddingNewSection(false);
                                setNewSectionName('');
                              }
                            }}
                          />
                          <button className="btn btn-secondary" style={{ padding: '6px 12px' }} onClick={() => { setIsAddingNewSection(false); setNewSectionName(''); }}>Cancel</button>
                          <button className="btn btn-primary" style={{ padding: '6px 12px' }} onClick={() => {
                            if (newSectionName.trim()) {
                              const title = newSectionName.trim();
                              handleUpdateHeaderConfig({ customSections: [...(paper?.headerConfig?.customSections || []), title] });
                              setDraftSection(title);
                              setQParentId('');
                            }
                            setIsAddingNewSection(false);
                            setNewSectionName('');
                          }}>Add</button>
                        </div>
                      ) : (
                        <select className="property-input" value={draftSection} onChange={(e) => {
                          if (e.target.value === '__ADD_NEW__') {
                            setIsAddingNewSection(true);
                          } else {
                            setDraftSection(e.target.value);
                            setQParentId('');
                          }
                        }}>
                          <option value="">No Section</option>
                          {Array.from(new Set([...sections.map(s => s.title), ...(paper?.headerConfig?.customSections || [])])).map(sTitle => <option key={sTitle} value={sTitle}>{sTitle}</option>)}
                          {!Array.from(new Set([...sections.map(s => s.title), ...(paper?.headerConfig?.customSections || [])])).includes(draftSection) && draftSection && (
                            <option value={draftSection}>{draftSection} (new)</option>
                          )}
                          <option value="__ADD_NEW__">+ Add New Section</option>
                        </select>
                      )}
                    </div>
                    <div className="property-field" style={{ flex: 1 }}>
                      <label className="property-label">Parent Question (Optional)</label>
                      <select className="property-input" value={qParentId} onChange={(e) => setQParentId(e.target.value)}>
                        <option value="">Top Level (No Parent)</option>
                        {parentCandidates.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
                      </select>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 12, marginBottom: 15, alignItems: 'flex-end' }}>
                    <div className="property-field" style={{ flex: 1, marginBottom: 0 }}>
                      <label className="property-label">Question Type</label>
                      <select className="property-input" value={draftType} onChange={(e) => setDraftType(e.target.value as any)}>
                        <option value="subjective">Subjective</option>
                        <option value="mcq">Multiple Choice</option>
                        <option value="text">Text / Reading Passage (No Marks)</option>
                      </select>
                    </div>
                    {draftType !== 'text' && (
                      <div className="property-field" style={{ flex: 1, marginBottom: 0 }}>
                        <label className="property-label">Marks</label>
                        <input type="number" className="property-input" value={draftMarks} onChange={(e) => setDraftMarks(parseInt(e.target.value) || 1)} min={1} />
                      </div>
                    )}
                    <div className="property-field" style={{ flex: 1, marginBottom: 0 }}>
                      <label className="property-label">Difficulty</label>
                      <select className="property-input" value={draftDifficulty} onChange={(e) => setDraftDifficulty(e.target.value as Difficulty)}>
                        <option value="easy">Easy</option>
                        <option value="medium">Medium</option>
                        <option value="hard">Hard</option>
                      </select>
                    </div>
                    <div className="property-field" style={{ flex: '0 0 auto', marginBottom: 0, paddingBottom: 6 }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 13, userSelect: 'none' }}>
                        <input
                          type="checkbox"
                          checked={draftIsOptional}
                          onChange={(e) => setDraftIsOptional(e.target.checked)}
                        />
                        <span>Optional Question</span>
                      </label>
                    </div>
                  </div>

                  {/* QUESTION CLASSIFICATION & TAXONOMY (Requirements 5, 6, 7) */}
                  <div style={{
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-color)',
                    borderRadius: 8,
                    padding: '12px 14px',
                    marginBottom: 15,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--border-color)', paddingBottom: 6 }}>
                      <span style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-secondary)' }}>
                        Question Classification & Taxonomy
                      </span>
                      <span style={{ fontSize: 11, color: '#2563eb', fontWeight: 600 }}>
                        Course & Subject pre-selected from Paper Details
                      </span>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
                      {/* Course Dropdown (Pre-selected from Paper Details) */}
                      <div>
                        <label className="property-label" style={{ fontSize: 11, marginBottom: 2 }}>Course / Board</label>
                        <select
                          className="property-input"
                          style={{ fontSize: 12, padding: '5px 8px' }}
                          value={draftCourseId}
                          onChange={(e) => setDraftCourseId(e.target.value)}
                        >
                          <option value="">No Course (Default: {getCourse(paper?.courseId)?.name || 'None'})</option>
                          {courses.map(c => (
                            <option key={c.id} value={c.id}>{c.name}</option>
                          ))}
                        </select>
                      </div>

                      {/* Subject Dropdown (Pre-selected from Paper Details) */}
                      <div>
                        <label className="property-label" style={{ fontSize: 11, marginBottom: 2 }}>Subject</label>
                        <select
                          className="property-input"
                          style={{ fontSize: 12, padding: '5px 8px' }}
                          value={draftSubjectId}
                          onChange={(e) => {
                            setDraftSubjectId(e.target.value);
                            if (draftChapterId) {
                              const ch = chapters.find(c => c.id === draftChapterId);
                              if (ch && ch.subjectId && ch.subjectId !== e.target.value) {
                                setDraftChapterId('');
                                setDraftTopicId('');
                              }
                            }
                          }}
                        >
                          <option value="">No Subject (Default: {getSubject(paper?.subjectId)?.name || 'None'})</option>
                          {subjects.map(s => (
                            <option key={s.id} value={s.id}>{s.name}</option>
                          ))}
                        </select>
                      </div>

                      {/* Chapter Dropdown */}
                      <div>
                        <label className="property-label" style={{ fontSize: 11, marginBottom: 2 }}>Chapter</label>
                        {isAddingChapter ? (
                          <div style={{ display: 'flex', gap: 4 }}>
                            <input
                              type="text"
                              className="property-input"
                              style={{ fontSize: 12, padding: '4px 8px' }}
                              autoFocus
                              placeholder="New chapter..."
                              value={newChapterName}
                              onChange={(e) => setNewChapterName(e.target.value)}
                              onKeyDown={async (e) => {
                                if (e.key === 'Enter' && newChapterName.trim()) {
                                  const cId = await createChapter(newChapterName.trim(), draftSubjectId || paper?.subjectId);
                                  if (cId) setDraftChapterId(cId);
                                  setIsAddingChapter(false);
                                  setNewChapterName('');
                                } else if (e.key === 'Escape') {
                                  setIsAddingChapter(false);
                                  setNewChapterName('');
                                }
                              }}
                            />
                            <button
                              className="btn btn-primary"
                              style={{ padding: '4px 8px', fontSize: 11 }}
                              onClick={async () => {
                                if (newChapterName.trim()) {
                                  const cId = await createChapter(newChapterName.trim(), draftSubjectId || paper?.subjectId);
                                  if (cId) setDraftChapterId(cId);
                                }
                                setIsAddingChapter(false);
                                setNewChapterName('');
                              }}
                            >Save</button>
                            <button
                              className="btn btn-secondary"
                              style={{ padding: '4px 6px', fontSize: 11 }}
                              onClick={() => { setIsAddingChapter(false); setNewChapterName(''); }}
                            >✕</button>
                          </div>
                        ) : (
                          <select
                            className="property-input"
                            style={{ fontSize: 12, padding: '5px 8px' }}
                            value={draftChapterId}
                            onChange={(e) => {
                              if (e.target.value === '__ADD_NEW__') {
                                setIsAddingChapter(true);
                              } else {
                                setDraftChapterId(e.target.value);
                                if (draftTopicId) {
                                  const tp = topics.find(t => t.id === draftTopicId);
                                  if (tp && tp.chapterId && tp.chapterId !== e.target.value) {
                                    setDraftTopicId('');
                                  }
                                }
                              }
                            }}
                          >
                            <option value="">Select Chapter (Optional)</option>
                            {chapters
                              .filter(ch => !draftSubjectId || !ch.subjectId || ch.subjectId === draftSubjectId)
                              .map(ch => (
                                <option key={ch.id} value={ch.id}>{ch.name}</option>
                              ))}
                            <option value="__ADD_NEW__">+ Add New Chapter...</option>
                          </select>
                        )}
                      </div>

                      {/* Topic Dropdown */}
                      <div>
                        <label className="property-label" style={{ fontSize: 11 }}>Topic</label>
                        {isAddingTopic ? (
                          <div style={{ display: 'flex', gap: 4 }}>
                            <input
                              type="text"
                              className="property-input"
                              style={{ fontSize: 12, padding: '4px 8px' }}
                              autoFocus
                              placeholder="New topic..."
                              value={newTopicName}
                              onChange={(e) => setNewTopicName(e.target.value)}
                              onKeyDown={async (e) => {
                                if (e.key === 'Enter' && newTopicName.trim()) {
                                  const tId = await createTopic(newTopicName.trim(), draftChapterId || undefined);
                                  if (tId) setDraftTopicId(tId);
                                  setIsAddingTopic(false);
                                  setNewTopicName('');
                                } else if (e.key === 'Escape') {
                                  setIsAddingTopic(false);
                                  setNewTopicName('');
                                }
                              }}
                            />
                            <button
                              className="btn btn-primary"
                              style={{ padding: '4px 8px', fontSize: 11 }}
                              onClick={async () => {
                                if (newTopicName.trim()) {
                                  const tId = await createTopic(newTopicName.trim(), draftChapterId || undefined);
                                  if (tId) setDraftTopicId(tId);
                                }
                                setIsAddingTopic(false);
                                setNewTopicName('');
                              }}
                            >Save</button>
                            <button
                              className="btn btn-secondary"
                              style={{ padding: '4px 6px', fontSize: 11 }}
                              onClick={() => { setIsAddingTopic(false); setNewTopicName(''); }}
                            >✕</button>
                          </div>
                        ) : (
                          <select
                            className="property-input"
                            style={{ fontSize: 12, padding: '5px 8px' }}
                            value={draftTopicId}
                            onChange={(e) => {
                              if (e.target.value === '__ADD_NEW__') {
                                setIsAddingTopic(true);
                              } else {
                                setDraftTopicId(e.target.value);
                              }
                            }}
                          >
                            <option value="">Select Topic (Optional)</option>
                            {topics
                              .filter(tp => !draftChapterId || !tp.chapterId || tp.chapterId === draftChapterId)
                              .map(tp => (
                                <option key={tp.id} value={tp.id}>{tp.name}</option>
                              ))}
                            <option value="__ADD_NEW__">+ Add New Topic...</option>
                          </select>
                        )}
                      </div>

                      {/* Category / Stream */}
                      <div>
                        <label className="property-label" style={{ fontSize: 11 }}>Category / Stream</label>
                        {isAddingCategory ? (
                          <div style={{ display: 'flex', gap: 4 }}>
                            <input
                              type="text"
                              className="property-input"
                              style={{ fontSize: 12, padding: '4px 8px' }}
                              autoFocus
                              placeholder="New stream/category..."
                              value={newCategoryName}
                              onChange={(e) => setNewCategoryName(e.target.value)}
                              onKeyDown={async (e) => {
                                if (e.key === 'Enter' && newCategoryName.trim()) {
                                  const catId = await createCategory(newCategoryName.trim());
                                  if (catId) setDraftCategoryId(catId);
                                  setIsAddingCategory(false);
                                  setNewCategoryName('');
                                } else if (e.key === 'Escape') {
                                  setIsAddingCategory(false);
                                  setNewCategoryName('');
                                }
                              }}
                            />
                            <button
                              className="btn btn-primary"
                              style={{ padding: '4px 8px', fontSize: 11 }}
                              onClick={async () => {
                                if (newCategoryName.trim()) {
                                  const catId = await createCategory(newCategoryName.trim());
                                  if (catId) setDraftCategoryId(catId);
                                }
                                setIsAddingCategory(false);
                                setNewCategoryName('');
                              }}
                            >Save</button>
                            <button
                              className="btn btn-secondary"
                              style={{ padding: '4px 6px', fontSize: 11 }}
                              onClick={() => { setIsAddingCategory(false); setNewCategoryName(''); }}
                            >✕</button>
                          </div>
                        ) : (
                          <select
                            className="property-input"
                            style={{ fontSize: 12, padding: '5px 8px' }}
                            value={draftCategoryId}
                            onChange={(e) => {
                              if (e.target.value === '__ADD_NEW__') {
                                setIsAddingCategory(true);
                              } else {
                                setDraftCategoryId(e.target.value);
                              }
                            }}
                          >
                            <option value="">Select Stream / Category (Optional)</option>
                            {categories.map(c => (
                              <option key={c.id} value={c.id}>{c.name}</option>
                            ))}
                            <option value="__ADD_NEW__">+ Add New Stream/Category...</option>
                          </select>
                        )}
                      </div>

                      {/* Cognitive Level Dropdown (Requirement 6) */}
                      <div>
                        <label className="property-label" style={{ fontSize: 11 }}>Cognitive Level (Bloom's)</label>
                        <select
                          className="property-input"
                          style={{ fontSize: 12, padding: '5px 8px' }}
                          value={draftCognitiveLevel}
                          onChange={(e) => setDraftCognitiveLevel(e.target.value as CognitiveLevel)}
                        >
                          {COGNITIVE_LEVELS.map(cl => (
                            <option key={cl.value} value={cl.value}>
                              {cl.label}{cl.value === 'understand' ? ' (Default)' : ''}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Sub-question Numbering Style (Requirement 5) */}
                      <div>
                        <label className="property-label" style={{ fontSize: 11 }}>Sub-question Numbering</label>
                        <select
                          className="property-input"
                          style={{ fontSize: 12, padding: '5px 8px' }}
                          value={draftSubNumberingStyle}
                          onChange={(e) => setDraftSubNumberingStyle(e.target.value as SubQuestionNumberingStyle)}
                        >
                          <option value="">Inherit from paper ({paper?.headerConfig?.subQuestionNumberingStyle || 'letters_paren'})</option>
                          <option value="letters_paren">(a), (b), (c)</option>
                          <option value="roman_paren">(i), (ii), (iii)</option>
                          <option value="numbers_paren">1), 2), 3)</option>
                          <option value="numbers_paren_both">(1), (2), (3)</option>
                          <option value="letters_dot">a., b., c.</option>
                          <option value="roman_dot">i., ii., iii.</option>
                          <option value="letters_upper_paren">(A), (B), (C)</option>
                          <option value="letters_upper_dot">A., B., C.</option>
                        </select>
                      </div>
                    </div>
                  </div>

                  <div className="property-field" style={{ marginBottom: 15 }}>
                    <label className="property-label">{draftType === 'text' ? 'Passage / Text Content' : 'Question Content'}</label>
                    <FullQuill value={draftContent} onChange={setDraftContent} placeholder={draftType === 'text' ? 'Enter reading passage or instructions...' : 'Enter your question...'} openMathDialog={openMathDialog} toolbarId="question-toolbar" onImageClick={handleQuillImageClick} />
                  </div>

                  {draftType === 'mcq' && (
                    <div className="property-field" style={{ marginBottom: 15 }}>
                      <label className="property-label">Options</label>
                      {draftOptions.map((opt, i) => (
                        <div key={i} style={{ marginBottom: 12 }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                            <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Option {String.fromCharCode(65 + i)}</label>
                            {draftOptions.length > 2 && (
                              <button className="hover-action-btn danger" onClick={() => handleRemoveOption(i)} style={{ padding: '2px 4px' }}>
                                <Trash2 size={12} />
                              </button>
                            )}
                          </div>
                          <FullQuill value={opt} onChange={(val) => { const newOpts = [...draftOptions]; newOpts[i] = val; setDraftOptions(newOpts); }} placeholder={`Option ${String.fromCharCode(65 + i)}`} openMathDialog={openMathDialog} toolbarId={`option-toolbar-${i}`} onImageClick={handleQuillImageClick} />
                        </div>
                      ))}
                      <button className="btn btn-secondary" onClick={handleAddOption} style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 4 }}>
                        <Plus size={14} /> Add Option
                      </button>
                    </div>
                  )}

                  <div style={{
                    marginTop: 20,
                    paddingLeft: 16,
                    borderLeft: '2px solid var(--border-color)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 12
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <label className="property-label" style={{ marginBottom: 0 }}>
                        Subquestions {draftSubquestions.length > 0 ? `(${draftSubquestions.length})` : ''}
                      </label>
                    </div>

                    {draftSubquestions.map((sq, index) => (
                      <div key={sq.id} style={{ backgroundColor: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: 8, position: 'relative', overflow: 'hidden' }}>
                        <div
                          onClick={() => handleUpdateDraftSubquestion(sq.id, 'isExpanded', !sq.isExpanded)}
                          style={{ padding: '12px 15px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer', backgroundColor: sq.isExpanded ? 'var(--bg-tertiary)' : 'transparent', borderBottom: sq.isExpanded ? '1px solid var(--border-color)' : 'none' }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, overflow: 'hidden' }}>
                            {sq.isExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                            <span style={{ fontSize: 13, fontWeight: 'bold', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>Subquestion {index + 1}</span>
                            {sq.isOptional && (
                              <span className="optional-badge" style={{ fontSize: 10, padding: '1px 6px' }}>Optional</span>
                            )}
                            {!sq.isExpanded && sq.content && (
                              <span style={{ fontSize: 13, color: 'var(--text-tertiary)', marginLeft: 10, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', flex: 1 }}>
                                {sq.content.replace(/<[^>]*>?/gm, '').replace(/&nbsp;/g, ' ') || 'Empty question'}
                              </span>
                            )}
                          </div>
                          <button className="hover-action-btn danger" onClick={(e) => { e.stopPropagation(); handleRemoveDraftSubquestion(sq.id); }} style={{ marginLeft: 10 }}>
                            <Trash2 size={14} />
                          </button>
                        </div>

                        {sq.isExpanded && (
                          <div style={{ padding: '15px' }}>
                            <div style={{ display: 'flex', gap: 12, marginBottom: 12, alignItems: 'flex-end', flexWrap: 'wrap' }}>
                              <div className="property-field" style={{ flex: 1, minWidth: 120, marginBottom: 0 }}>
                                <label className="property-label">Question Type</label>
                                <select className="property-input" value={sq.type} onChange={(e) => handleUpdateDraftSubquestion(sq.id, 'type', e.target.value)}>
                                  <option value="subjective">Subjective</option>
                                  <option value="mcq">Multiple Choice</option>
                                  <option value="text">Text / Reading Passage</option>
                                </select>
                              </div>
                              {sq.type !== 'text' && (
                                <div className="property-field" style={{ flex: 1, minWidth: 80, marginBottom: 0 }}>
                                  <label className="property-label">Marks</label>
                                  <input type="number" className="property-input" value={sq.marks} onChange={(e) => handleUpdateDraftSubquestion(sq.id, 'marks', parseInt(e.target.value) || 1)} min={1} />
                                </div>
                              )}
                              <div className="property-field" style={{ flex: 1, minWidth: 130, marginBottom: 0 }}>
                                <label className="property-label">Cognitive Level</label>
                                <select
                                  className="property-input"
                                  value={sq.cognitiveLevel || 'understand'}
                                  onChange={(e) => handleUpdateDraftSubquestion(sq.id, 'cognitiveLevel', e.target.value as CognitiveLevel)}
                                >
                                  {COGNITIVE_LEVELS.map(cl => (
                                    <option key={cl.value} value={cl.value}>
                                      {cl.label}{cl.value === 'understand' ? ' (Default)' : ''}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div className="property-field" style={{ flex: 1, minWidth: 140, marginBottom: 0 }}>
                                <label className="property-label">Child Sub-Q Format</label>
                                <select
                                  className="property-input"
                                  value={sq.subNumberingStyle || ''}
                                  onChange={(e) => handleUpdateDraftSubquestion(sq.id, 'subNumberingStyle', (e.target.value || undefined) as any)}
                                >
                                  <option value="">Inherit</option>
                                  <option value="letters_paren">(a), (b), (c)</option>
                                  <option value="roman_paren">(i), (ii), (iii)</option>
                                  <option value="numbers_paren">1), 2), 3)</option>
                                  <option value="numbers_paren_both">(1), (2), (3)</option>
                                  <option value="letters_dot">a., b., c.</option>
                                  <option value="roman_dot">i., ii., iii.</option>
                                  <option value="letters_upper_paren">(A), (B), (C)</option>
                                  <option value="letters_upper_dot">A., B., C.</option>
                                </select>
                              </div>
                              <div className="property-field" style={{ flex: '0 0 auto', marginBottom: 0, paddingBottom: 6 }}>
                                <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 13, userSelect: 'none' }}>
                                  <input
                                    type="checkbox"
                                    checked={sq.isOptional || false}
                                    onChange={(e) => handleUpdateDraftSubquestion(sq.id, 'isOptional', e.target.checked)}
                                  />
                                  <span>Optional</span>
                                </label>
                              </div>
                            </div>

                            <div className="property-field" style={{ marginBottom: sq.type === 'mcq' ? 12 : 0 }}>
                              <label className="property-label">Question Content</label>
                              <FullQuill value={sq.content} onChange={(val) => handleUpdateDraftSubquestion(sq.id, 'content', val)} placeholder="Enter subquestion..." openMathDialog={openMathDialog} toolbarId={`subq-toolbar-${sq.id}`} onImageClick={handleQuillImageClick} />
                            </div>

                            {sq.type === 'mcq' && (
                              <div className="property-field" style={{ marginBottom: 0 }}>
                                <label className="property-label">Options</label>
                                {sq.options.map((opt, i) => (
                                  <div key={i} style={{ marginBottom: 8, display: 'flex', gap: 8, alignItems: 'center' }}>
                                    <span style={{ fontSize: 12, color: 'var(--text-secondary)', width: 16 }}>{String.fromCharCode(65 + i)}</span>
                                    <div style={{ flex: 1 }}>
                                      <FullQuill value={opt} onChange={(val) => {
                                        const newOpts = [...sq.options];
                                        newOpts[i] = val;
                                        handleUpdateDraftSubquestion(sq.id, 'options', newOpts);
                                      }} placeholder={`Option ${String.fromCharCode(65 + i)}`} openMathDialog={openMathDialog} toolbarId={`subq-opt-toolbar-${sq.id}-${i}`} onImageClick={handleQuillImageClick} />
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    ))}

                    <button
                      className="btn btn-secondary"
                      style={{ alignSelf: 'flex-start', display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}
                      onClick={handleAddDraftSubquestion}
                    >
                      <Plus size={14} /> Add Subquestion
                    </button>
                  </div>
                </div>
              )}
            </div>

            {activeView === 'add-question' && (
              <div className="modal-actions" style={{ padding: '15px 20px', borderTop: '1px solid var(--border-color)', backgroundColor: 'var(--bg-secondary)', flexShrink: 0 }}>
                <button className="btn btn-secondary" onClick={handleCancelDraft}>Cancel</button>
                <button className="btn btn-primary" onClick={handleAddDraftToPaper} disabled={saving || !draftContent.trim()}>
                  {saving ? (editingQuestionId ? 'Updating...' : 'Saving...') : (editingQuestionId ? 'Update & Save All' : 'Save Question & Subquestions')}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* PAPER SETTINGS DRAWER - SLIDES FROM RIGHT (NO BLUR OVERLAY, REAL-TIME VISIBILITY) */}
      {showPaperSettings && (
        <div className="drawer-panel drawer-right" onClick={(e) => e.stopPropagation()}>
          <div className="drawer-header">
            <div className="drawer-title">
              <Settings size={18} color="#2563eb" />
              <span>Paper Settings</span>
            </div>
            <button className="drawer-close-btn" onClick={() => setShowPaperSettings(false)} title="Close Paper Settings">
              <X size={18} />
            </button>
          </div>
          <div className="drawer-content">
            <div className="drawer-section-divider" style={{ marginTop: 0 }}>Paper Details</div>
            <div className="property-field">
              <label className="property-label">Paper Title</label>
              <input
                type="text"
                className="property-input"
                value={paper.title}
                onChange={(e) => updateQuestionPaper(paper.id, { title: e.target.value })}
              />
            </div>

            <div className="drawer-section-divider">Typography & Sizing</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div className="property-field">
                <label className="property-label">Base Font Size (px)</label>
                <LazyNumberInput
                  className="property-input"
                  value={paper.headerConfig?.fontSize || 14}
                  onChange={(val) => handleUpdateHeaderConfig({ fontSize: val })}
                  placeholder="14"
                  fallback={14}
                />
              </div>
              <div className="property-field">
                <label className="property-label">Body Font Size (px)</label>
                <LazyNumberInput
                  className="property-input"
                  value={paper.headerConfig?.bodyFontSize || paper.headerConfig?.fontSize || 14}
                  onChange={(val) => handleUpdateHeaderConfig({ bodyFontSize: val })}
                  fallback={14}
                />
              </div>
              <div className="property-field">
                <label className="property-label">Equation Font Size (px)</label>
                <LazyNumberInput
                  className="property-input"
                  value={paper.headerConfig?.equationFontSize || 18}
                  onChange={(val) => handleUpdateHeaderConfig({ equationFontSize: val })}
                  min={8}
                  placeholder="18"
                  fallback={18}
                />
              </div>
              <div className="property-field">
                <label className="property-label">School Name Size (px)</label>
                <LazyNumberInput
                  className="property-input"
                  value={paper.headerConfig?.schoolNameFontSize || 24}
                  onChange={(val) => handleUpdateHeaderConfig({ schoolNameFontSize: val })}
                  fallback={24}
                />
              </div>
              <div className="property-field">
                <label className="property-label">Paper Title Size (px)</label>
                <LazyNumberInput
                  className="property-input"
                  value={paper.headerConfig?.titleFontSize || 16}
                  onChange={(val) => handleUpdateHeaderConfig({ titleFontSize: val })}
                  fallback={16}
                />
              </div>
              <div className="property-field">
                <label className="property-label">Section Title Size (px)</label>
                <LazyNumberInput
                  className="property-input"
                  value={paper.headerConfig?.sectionTitleFontSize || 16}
                  onChange={(val) => handleUpdateHeaderConfig({ sectionTitleFontSize: val })}
                  fallback={16}
                />
              </div>
              <div className="property-field">
                <label className="property-label">Instructions Size (px)</label>
                <LazyNumberInput
                  className="property-input"
                  value={paper.headerConfig?.instructionsFontSize || 13}
                  onChange={(val) => handleUpdateHeaderConfig({ instructionsFontSize: val })}
                  fallback={13}
                />
              </div>
              <div className="property-field">
                <label className="property-label">Meta Info Size (px)</label>
                <LazyNumberInput
                  className="property-input"
                  value={paper.headerConfig?.infoFontSize || 13}
                  onChange={(val) => handleUpdateHeaderConfig({ infoFontSize: val })}
                  fallback={13}
                />
              </div>
              <div className="property-field" style={{ gridColumn: '1 / -1' }}>
                <label className="property-label">Font Family</label>
                <select
                  className="property-input"
                  value={paper.headerConfig?.fontFamily || "'Noto Serif', serif"}
                  onChange={(e) => handleUpdateHeaderConfig({ fontFamily: e.target.value })}
                >
                  <option value="'Noto Serif', serif">Noto Serif (Default)</option>
                  <option value="Georgia, serif">Georgia</option>
                  <option value="'Times New Roman', serif">Times New Roman</option>
                  <option value="Inter, sans-serif">Inter</option>
                  <option value="Arial, sans-serif">Arial</option>
                  <option value="Courier New, monospace">Courier New</option>
                </select>
              </div>
            </div>

            <div className="drawer-section-divider">Exact Target Pages</div>
            <div className="pf-section-card">
              <div className="pf-row-between">
                <span style={{ fontSize: 11.5, fontWeight: 600, color: '#334155' }}>Target Page Count</span>
                <span className="pf-mono-badge">t = {layoutT.toFixed(2)}</span>
              </div>

              <div className="pf-target-grid">
                {(['auto', 1, 2, 3, 4] as const).map((opt) => {
                  const isActive = !manualLayoutOverride && targetPages === opt;
                  return (
                    <button
                      key={String(opt)}
                      type="button"
                      className={`pf-target-btn ${isActive ? 'is-active' : ''}`}
                      onClick={() => solveTargetPages(opt)}
                    >
                      {opt === 'auto' ? 'Auto' : opt === 1 ? '1 Pg' : `${opt} Pgs`}
                    </button>
                  );
                })}
              </div>

              {impossibleFitMsg && (
                <div className="pf-alert">
                  <strong>Readability Floor Hit (10pt min):</strong> {impossibleFitMsg}
                </div>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div className="pf-row-between" style={{ fontSize: 11 }}>
                  <span style={{ color: '#475569', fontWeight: 600 }}>4-Stage Layout Ladder</span>
                  <span style={{ fontFamily: 'ui-monospace, monospace', color: '#4338ca', fontWeight: 600 }}>
                    {layoutParams.stageName}
                  </span>
                </div>
                <input
                  type="range"
                  min="-0.25"
                  max="1.00"
                  step="0.01"
                  value={layoutT}
                  onChange={(e) => {
                    const nextT = Math.round(parseFloat(e.target.value) * 100) / 100;
                    setImpossibleFitMsg(null);
                    void handleUpdateHeaderConfig({
                      pageFit: {
                        ...(paper.headerConfig?.pageFit || {}),
                        layoutT: nextT,
                        manualOverride: true,
                      },
                    });
                  }}
                  style={{ width: '100%', accentColor: '#4f46e5', cursor: 'pointer', height: 6 }}
                />
                <div className="pf-stage-grid">
                  {[
                    { num: 1, label: 'S1 Gaps' },
                    { num: 2, label: 'S2 2×2' },
                    { num: 3, label: 'S3 Margin' },
                    { num: 4, label: 'S4 Font' },
                  ].map((s) => {
                    const isCurrent = layoutParams.activeStage === s.num;
                    const isReached = layoutParams.activeStage >= s.num;
                    return (
                      <div
                        key={s.num}
                        className={`pf-stage-pill ${isCurrent ? 'is-current' : isReached ? 'is-reached' : ''}`}
                      >
                        {s.label}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="pf-telemetry-strip">
                <span className="pf-telemetry-chip">Pages: <strong>{pageMetrics.totalPages}</strong></span>
                <span className="pf-telemetry-chip">Font: <strong>{layoutParams.fontPt.toFixed(1)}pt</strong></span>
                <span className="pf-telemetry-chip">Margin: <strong>{layoutParams.marginMm.toFixed(1)}mm</strong></span>
                <span className="pf-telemetry-chip">MCQ: <strong>{layoutParams.mcqCols === 2 ? '2×2' : '1-col'}</strong></span>
                <span className="pf-telemetry-chip">Free: <strong>{pageMetrics.lastPageDeadSpaceMm.toFixed(0)}mm</strong></span>
              </div>
            </div>

            <div className="drawer-section-divider">Page Break &amp; Overflow Mode</div>
            <div className="pf-mode-list">
              {([
                {
                  mode: 'intact' as PageBreakMode,
                  title: 'Keep Intact',
                  desc: 'Atomic question blocks (Next-Fit). Keeps whole questions together on a page.',
                },
                {
                  mode: 'subsplit' as PageBreakMode,
                  title: 'Smart Sub-Split',
                  desc: 'Keeps stem + first child together; flows sub-parts (a)–(d) cleanly across pages.',
                },
                {
                  mode: 'overflow' as PageBreakMode,
                  title: 'Full Text Overflow',
                  desc: 'Allows long passages and questions to split cleanly across page boundaries.',
                },
              ]).map((item) => {
                const isActive = breakMode === item.mode;
                return (
                  <button
                    key={item.mode}
                    type="button"
                    className={`pf-mode-btn ${isActive ? 'is-active' : ''}`}
                    onClick={() => {
                      if (!manualLayoutOverride && targetPages !== 'auto') {
                        solveTargetPages(targetPages, item.mode);
                      } else {
                        void handleUpdateHeaderConfig({
                          pageFit: {
                            ...(paper.headerConfig?.pageFit || {}),
                            breakMode: item.mode,
                          },
                        });
                      }
                    }}
                  >
                    <span className="pf-mode-dot" />
                    <div>
                      <div className="pf-mode-title">{item.title}</div>
                      <div className="pf-mode-desc">{item.desc}</div>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="drawer-section-divider">Diagnostic Overlays (.no-print)</div>
            <div className="pf-section-card">
              <label className="pf-toggle-row">
                <span>Bottom Dead-Space Hatch</span>
                <input
                  type="checkbox"
                  checked={showDeadSpace}
                  onChange={(e) => setShowDeadSpace(e.target.checked)}
                  style={{ width: 16, height: 16, cursor: 'pointer', accentColor: '#f59e0b' }}
                />
              </label>
              <label className="pf-toggle-row">
                <span>A4 Margin Guides</span>
                <input
                  type="checkbox"
                  checked={showMarginGuides}
                  onChange={(e) => setShowMarginGuides(e.target.checked)}
                  style={{ width: 16, height: 16, cursor: 'pointer', accentColor: '#4f46e5' }}
                />
              </label>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingTop: 2 }}>
                <div className="pf-row-between">
                  <span style={{ fontSize: 11.5, fontWeight: 600, color: '#334155' }}>Preview Zoom</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span className="pf-mono-badge">{previewZoom}%</span>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ padding: '2px 7px', fontSize: 10.5, borderRadius: 5 }}
                      onClick={handleAutoFitZoom}
                    >
                      Auto
                    </button>
                  </div>
                </div>
                <input
                  type="range"
                  min="40"
                  max="115"
                  step="2"
                  value={previewZoom}
                  onChange={(e) => setPreviewZoom(parseInt(e.target.value, 10) || 100)}
                  style={{ width: '100%', accentColor: '#4f46e5', cursor: 'pointer', height: 6 }}
                />
                <span style={{ fontSize: 10.5, color: '#64748b' }}>
                  Zoom only scales preview; PDF export always captures at unscaled 100%.
                </span>
              </div>
            </div>

            <div className="drawer-section-divider">Institution</div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 0 4px 0' }}>
              <div>
                <div style={{ fontSize: 13, fontWeight: 600, color: '#1e293b' }}>Show Institution on Paper</div>
                <div style={{ fontSize: 11, color: '#64748b' }}>Display institution heading on paper</div>
              </div>
              <input
                type="checkbox"
                checked={paper.headerConfig?.visibleHeaderFields?.schoolName !== false}
                onChange={(e) => handleUpdateHeaderConfig({
                  visibleHeaderFields: {
                    ...(paper.headerConfig?.visibleHeaderFields || {}),
                    schoolName: e.target.checked
                  }
                })}
                style={{ width: 17, height: 17, cursor: 'pointer', accentColor: '#2563eb' }}
              />
            </div>
            <div className="property-field">
              <label className="property-label">Institution Name</label>
              <input
                type="text"
                className="property-input"
                value={paper.headerConfig?.schoolName !== undefined ? paper.headerConfig.schoolName : (user?.schoolName || '')}
                onChange={(e) => {
                  void handleUpdateHeaderConfig({ schoolName: e.target.value });
                }}
                placeholder="Enter Institution name..."
              />
            </div>
            <div className="property-field">
              <label className="property-label">Institution Logo</label>
              <input
                type="file"
                accept="image/*"
                onChange={handleLogoUpload}
                className="property-input"
                style={{ fontSize: 12 }}
              />
              {paper.headerConfig?.logoUrl && (
                <button
                  className="btn btn-danger"
                  onClick={() => handleUpdateHeaderConfig({ logoUrl: undefined })}
                  style={{ width: '100%', marginTop: 8, fontSize: 12, padding: '4px 8px' }}
                >
                  Remove Logo
                </button>
              )}
            </div>

            <div className="drawer-section-divider">Exam Details &amp; Academic Setup</div>
            <div style={{ display: 'flex', gap: 12 }}>
              <AcademicSelectField
                label="Course"
                emptyLabel="No Course"
                value={paper.courseId || ''}
                options={courses}
                onChange={(val) => updateQuestionPaper(paper.id, { courseId: val || undefined })}
                onCreate={createCourse}
              />
              <AcademicSelectField
                label="Subject"
                emptyLabel="No Subject"
                value={paper.subjectId || ''}
                options={subjects}
                onChange={(val) => updateQuestionPaper(paper.id, { subjectId: val || undefined })}
                onCreate={createSubject}
              />
            </div>
            <div style={{ display: 'flex', gap: 12 }}>
              <AcademicSelectField
                label="Class"
                emptyLabel="No Class"
                value={paper.classId || ''}
                options={classes}
                onChange={(val) => updateQuestionPaper(paper.id, { classId: val || undefined })}
                onCreate={createClass}
              />
              <AcademicSelectField
                label="Category / Stream"
                emptyLabel="No Category"
                value={paper.headerConfig?.categoryId || ''}
                options={categories}
                onChange={(val) => handleUpdateHeaderConfig({ categoryId: val || undefined })}
                onCreate={createCategory}
              />
            </div>
            <div style={{ display: 'flex', gap: 12 }}>
              <AcademicSelectField
                label="Chapter"
                emptyLabel="No Chapter"
                value={paper.headerConfig?.chapterId || ''}
                options={chapters}
                onChange={(val) => handleUpdateHeaderConfig({ chapterId: val || undefined })}
                onCreate={(name) => createChapter(name, paper.subjectId)}
              />
              <AcademicSelectField
                label="Topic"
                emptyLabel="No Topic"
                value={paper.headerConfig?.topicId || ''}
                options={topics}
                onChange={(val) => handleUpdateHeaderConfig({ topicId: val || undefined })}
                onCreate={(name) => createTopic(name, paper.headerConfig?.chapterId)}
              />
            </div>
            <div style={{ display: 'flex', gap: 12 }}>
              <div className="property-field" style={{ flex: 1 }}>
                <label className="property-label">Date</label>
                <input
                  type="date"
                  className="property-input"
                  value={paper.date || ''}
                  onChange={(e) => updateQuestionPaper(paper.id, { date: e.target.value })}
                />
              </div>
              <div className="property-field" style={{ flex: 1 }}>
                <label className="property-label">Duration (min)</label>
                <LazyNumberInput
                  className="property-input"
                  value={paper.duration || 0}
                  onChange={(val) => updateQuestionPaper(paper.id, { duration: val })}
                  fallback={0}
                />
              </div>
            </div>
            <div style={{ display: 'flex', gap: 12 }}>
              <div className="property-field" style={{ flex: 1 }}>
                <label className="property-label">Max Marks</label>
                <LazyNumberInput
                  className="property-input"
                  value={paper.maxMarks || 0}
                  onChange={(val) => updateQuestionPaper(paper.id, { maxMarks: val })}
                  fallback={0}
                />
              </div>
              <div style={{ flex: 1 }} />
            </div>

            <div className="drawer-section-divider">Instructions</div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 0 4px 0' }}>
              <div>
                <div style={{ fontSize: 13, fontWeight: 600, color: '#1e293b' }}>Show Instructions on Paper</div>
                <div style={{ fontSize: 11, color: '#64748b' }}>Display exam instructions below the header</div>
              </div>
              <input
                type="checkbox"
                checked={paper.headerConfig?.visibleHeaderFields?.instructions !== false}
                onChange={(e) => handleUpdateHeaderConfig({
                  visibleHeaderFields: {
                    ...(paper.headerConfig?.visibleHeaderFields || {}),
                    instructions: e.target.checked
                  }
                })}
                style={{ width: 17, height: 17, cursor: 'pointer', accentColor: '#2563eb' }}
              />
            </div>
            <div className="property-field">
              <label className="property-label">Instructions</label>
              <FullQuill
                value={paper.instructions || ''}
                onChange={(val) => updateQuestionPaper(paper.id, { instructions: val })}
                placeholder="Enter instructions..."
                openMathDialog={openMathDialog}
                toolbarId="instructions-toolbar"
                onImageClick={handleQuillImageClick}
              />
            </div>
          </div>
          <div className="drawer-footer">
            <button className="btn btn-primary" style={{ width: '100%', justifyContent: 'center' }} onClick={() => setShowPaperSettings(false)}>Done</button>
          </div>
        </div>
      )}

      {/* MathLive Equation Dialog (Rendered last with highest z-index so it always appears above the Question Modal) */}
      {showMathDialog && (
        <Suspense fallback={null}>
          <MathLiveDialog
            open={showMathDialog}
            initialLatex={initialMathLatex}
            onClose={() => setShowMathDialog(false)}
            onInsert={(latex) => {
              mathDialogCallbackRef.current?.(latex);
            }}
          />
        </Suspense>
      )}

      {/* QUESTION VIEW PREVIEW MODAL */}
      {viewingQuestion && (
        <Suspense fallback={null}>
        <QuestionViewModal
          question={viewingQuestion}
          isOpen={!!viewingQuestion}
          onClose={() => setViewingQuestion(null)}
          onInsert={async (vq) => {
            const targetSection = vq.targetSection || draftSection || sections[0]?.title || 'Section A';
            const parentId = vq.parentQuestionId || undefined;
            const isOpt = vq.isOptional || false;
            const subqs = vq.subquestions || [];
            const hasSubqs = subqs.length > 0;
            const totalMarksForSet = hasSubqs
              ? subqs.reduce((acc, s) => acc + (s.marks || 1), 0)
              : (vq.marks || 1);

            const matchedShared = sharedQuestions.find(sq => sq.id === vq.parentSharedId || sq.id === vq.id);
            let insertedParentPqId = '';
            if (matchedShared) {
              insertedParentPqId = await importSharedQuestionToPaper(
                paper.id,
                { ...matchedShared, marks: totalMarksForSet },
                targetSection,
                totalMarksForSet,
                parentId,
                isOpt
              );
            } else {
              insertedParentPqId = await createAndAddQuestion(
                paper.id,
                vq.content,
                vq.questionType,
                vq.options,
                targetSection,
                parentId,
                totalMarksForSet,
                paper.courseId,
                paper.subjectId,
                paper.classId,
                vq.difficulty || 'medium',
                vq.explanation,
                vq.imageUrl,
                vq.typeHeader,
                isOpt,
                vq.parentSharedId || undefined,
                vq.isShared ? 'SHARED' : 'ORIGINAL',
                {
                  courseId: vq.courseId,
                  subjectId: vq.subjectId,
                  classId: vq.classId,
                  chapterId: vq.chapterId,
                  topicId: vq.topicId,
                  categoryId: vq.categoryId,
                  cognitiveLevel: vq.cognitiveLevel,
                }
              );
            }

            if (hasSubqs && insertedParentPqId) {
              for (const sq of subqs) {
                await createAndAddQuestion(
                  paper.id,
                  sq.content,
                  sq.questionType || 'subjective',
                  sq.options,
                  targetSection,
                  insertedParentPqId,
                  sq.marks || 1,
                  paper.courseId,
                  paper.subjectId,
                  paper.classId,
                  sq.difficulty || 'medium',
                  sq.explanation,
                  undefined,
                  undefined,
                  false,
                  undefined,
                  matchedShared || vq.isShared ? 'SHARED' : 'ORIGINAL',
                  {
                    cognitiveLevel: sq.cognitiveLevel,
                  }
                );
              }
            }

            setViewingQuestion(null);
            showToastMessage(
              hasSubqs
                ? `Question and ${subqs.length} subquestions added to paper!`
                : parentId
                  ? 'Added as subquestion!'
                  : 'Question added to paper!'
            );
          }}
        />
        </Suspense>
      )}

      {/* SECTION EDIT & DESCRIPTION MODAL */}
      {editingSection && (
        <Suspense fallback={null}>
          <SectionEditModal
            isOpen={!!editingSection}
            sectionName={editingSection.name}
            sectionDescription={editingSection.description}
            onClose={() => setEditingSection(null)}
            onSave={(newName, newDesc) => {
              handleSaveSectionEdit(editingSection.oldName, newName, newDesc);
              setEditingSection(null);
            }}
          />
        </Suspense>
      )}

      {/* Floating Action Button (FAB) to Add Question */}
      <button
        type="button"
        className="editor-fab-add-question hide-on-print"
        onClick={handleOpenAddQuestion}
        title="Add Question"
        aria-label="Add Question"
      >
        <Plus size={18} />
        <span>Add Question</span>
      </button>

      {showToast && (
        <div className="toast-notification">
          <Check size={18} />
          {toastMessage}
        </div>
      )}

      <SignInModal
        open={showExportSignIn}
        onClose={() => setShowExportSignIn(false)}
        onSuccess={() => {
          void exportPDF(true);
        }}
      />

      {pdfPreviewData && (
        <Suspense fallback={null}>
          <PdfPreviewModal
            data={pdfPreviewData}
            onClose={() => setPdfPreviewData(null)}
            onDownload={() => {
              if (!pdfPreviewData) return;
              const a = document.createElement('a');
              a.href = pdfPreviewData.blobUrl;
              a.download = pdfPreviewData.filename;
              document.body.appendChild(a);
              a.click();
              a.remove();
              showToastMessage('PDF downloaded!');
            }}
          />
        </Suspense>
      )}

    </div>
  );
}
