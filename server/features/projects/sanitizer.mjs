import { sanitize, validate } from '../../core/sanitizer.mjs'
import { loadSchema } from '../../core/request-validation.mjs'

const registrySchema = loadSchema('projects')
const projectSchema = loadSchema('project')

function check(data, schema, what) {
  const clean = sanitize(data, schema)
  const { valid, errors } = validate(clean, schema)
  if (!valid) {
    const [first] = errors
    throw new Error(
      `${what} is not valid: ${first.instancePath || '/'} ${first.message}`,
    )
  }
  return clean
}

/** Fill defaults in the registry; throws when a required field is missing. */
export const sanitizeRegistry = (data) =>
  check(data, registrySchema, 'projects-data.json')

/** Fill defaults in a project file; throws when a required field is missing. */
export const sanitizeProject = (data) =>
  check(data, projectSchema, 'project.json')
