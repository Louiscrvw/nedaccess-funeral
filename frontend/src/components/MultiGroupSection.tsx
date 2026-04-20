import { useState, useCallback, useMemo, memo } from 'react';
import {
  Accordion,
  AccordionSummary,
  AccordionDetails,
  Typography,
  Box,
  Chip,
} from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import type { BaseSection, GroupDefinition } from '../types/form';
import PlainStateFieldRenderer from '../adapters/FieldRenderingAdapter';

interface MultiGroupSectionProps {
  section: BaseSection;
  applicationId: string | number;
  formData: Record<string, any>;
  sectionDataMap: Record<string, any[]>;
  onFieldChange: (fieldKey: string, value: any) => void;
  onSectionDataChange: (sectionKey: string, data: any[]) => void;
  fieldVisibility: Map<string, boolean>;
  isAgentMode?: boolean;
  RepeaterEditor: React.ComponentType<{
    applicationId: string | number;
    sectionKey: string;
    itemLabel?: string;
    fields: any[];
    initialItems?: any[];
    formData: Record<string, any>;
    onDataChange?: (sectionKey: string, data: any[]) => void;
    maxItems?: number;
  }>;
}

function groupItemCount(group: GroupDefinition, sectionDataMap: Record<string, any[]>): number {
  const data = sectionDataMap[group.key];
  return Array.isArray(data) ? data.length : 0;
}

function MultiGroupSectionInner({
  section,
  applicationId,
  formData,
  sectionDataMap,
  onFieldChange,
  onSectionDataChange,
  fieldVisibility,
  isAgentMode,
  RepeaterEditor,
}: MultiGroupSectionProps) {
  const groups = section.groups || [];
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());

  const handleAccordionToggle = useCallback((groupKey: string) => {
    setExpanded(prev => {
      const next = new Set(prev);
      if (next.has(groupKey)) {
        next.delete(groupKey);
      } else {
        next.add(groupKey);
      }
      return next;
    });
  }, []);

  const summaryChips = useMemo(() => {
    const map: Record<string, { label: string; count: number }> = {};
    for (const g of groups) {
      if (g.groupType === 'repeater') {
        map[g.key] = { label: g.itemLabel || 'Items', count: groupItemCount(g, sectionDataMap) };
      }
    }
    return map;
  }, [groups, sectionDataMap]);

  return (
    <Box>
      <Typography variant="h6" sx={{ mb: 1 }}>
        {section.title}
      </Typography>
      {section.description && (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          {section.description}
        </Typography>
      )}

      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
        {groups.map((group) => {
          const isExpanded = expanded.has(group.key);
          const chipInfo = summaryChips[group.key];

          return (
            <Accordion
              key={group.key}
              expanded={isExpanded}
              onChange={() => handleAccordionToggle(group.key)}
              disableGutters
              sx={{
                border: '1px solid',
                borderColor: 'divider',
                '&:before': { display: 'none' },
                borderRadius: 1,
                overflow: 'hidden',
              }}
            >
              <AccordionSummary
                expandIcon={<ExpandMoreIcon />}
                sx={{
                  bgcolor: isExpanded ? 'action.selected' : 'grey.50',
                  minHeight: 48,
                  '& .MuiAccordionSummary-content': { alignItems: 'center', gap: 1.5 },
                }}
              >
                <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
                  {group.title}
                </Typography>
                {group.groupType === 'repeater' && chipInfo && (
                  <Chip
                    label={`${chipInfo.count} ${chipInfo.count === 1 ? chipInfo.label : chipInfo.label + 's'}`}
                    size="small"
                    color={chipInfo.count > 0 ? 'primary' : 'default'}
                    variant={chipInfo.count > 0 ? 'filled' : 'outlined'}
                  />
                )}
              </AccordionSummary>
              <AccordionDetails sx={{ p: { xs: 1.5, sm: 2 } }}>
                {group.description && (
                  <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                    {group.description}
                  </Typography>
                )}

                {group.groupType === 'repeater' ? (
                  <RepeaterEditor
                    applicationId={applicationId}
                    sectionKey={group.key}
                    itemLabel={group.itemLabel}
                    fields={group.fields || []}
                    initialItems={sectionDataMap[group.key] || []}
                    formData={formData}
                    onDataChange={onSectionDataChange}
                    maxItems={group.maxItems}
                  />
                ) : (
                  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
                    {(group.fields || []).map((field) => {
                      const fieldPath = `${group.key}.${field.key}`;
                      const isVisible = fieldVisibility.get(fieldPath);
                      if (isVisible === false) return null;

                      const resolvedField = (isAgentMode && field.agentLabel)
                        ? { ...field, label: field.agentLabel }
                        : field;

                      return (
                        <Box key={field.key}>
                          <PlainStateFieldRenderer
                            field={resolvedField}
                            fieldPath={fieldPath}
                            formData={formData}
                            onFieldChange={onFieldChange}
                          />
                        </Box>
                      );
                    })}
                  </Box>
                )}
              </AccordionDetails>
            </Accordion>
          );
        })}
      </Box>
    </Box>
  );
}

const MultiGroupSection = memo(MultiGroupSectionInner);
export default MultiGroupSection;
