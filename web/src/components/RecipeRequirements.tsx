import { createContext, useContext } from 'react'
import { TriangleAlert } from 'lucide-react'
import { items, type CatalogRecipe } from '../data/catalog'

export const RecipeCharacter = createContext<{
  level: number | null
  skills?: Record<string, number | null>
  learnLevels?: Record<number, number>
}>({ level: null })

export function RecipeRequirements({ recipe, warningsOnly = false }: { recipe: CatalogRecipe; warningsOnly?: boolean }) {
  const { level, skills, learnLevels } = useContext(RecipeCharacter)
  const item = recipe.outputId ? items[recipe.outputId] : undefined
  const learnLevel = learnLevels?.[recipe.id] ?? recipe.learnLevel
  const useLevel = recipe.outputRequiredLevel ?? (item ? item.requiredLevel ?? 1 : undefined)
  const skill = skills?.[recipe.profession]
  const rows = [
    { label: 'Profession skill', value: recipe.skill == null ? 'Unlisted' : recipe.profession + ' ' + recipe.skill,
      above: skill != null && recipe.skill != null && recipe.skill > skill, current: 'Your skill ' + skill },
    { label: 'Recipe spell', value: learnLevel == null ? 'Level unlisted' : 'Level ' + learnLevel + ' to learn',
      above: level != null && learnLevel != null && learnLevel > level, current: 'Your level ' + level },
    ...(recipe.outputId ? [{ label: 'Crafted item', value: useLevel == null ? 'Level unlisted' : useLevel === 1 ? 'Any level to use' : 'Level ' + useLevel + ' to use',
      above: level != null && useLevel != null && useLevel > level, current: 'Your level ' + level }] : []),
  ]
  const visible = warningsOnly ? rows.filter(row => row.above) : rows
  if (!visible.length) return null
  return <span className={'recipe-requirements' + (warningsOnly ? ' compact' : '')}>
    {visible.map(row => <span key={row.label} className={row.above ? 'requirement-above' : undefined}
      title={row.above ? (row.label === 'Profession skill' ? 'Above your current profession skill' : 'Above your current character level') : undefined}>
      {row.above && <TriangleAlert size={13} aria-hidden="true"/>}
      <span>{row.label} · {row.value}{row.above && ' · ' + row.current}</span>
    </span>)}
    {!warningsOnly && level == null && <span>Character level unknown</span>}
  </span>
}
