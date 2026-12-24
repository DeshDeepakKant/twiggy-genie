import type { User } from '@/lib/types';

const DIETS = [['nonveg', 'Non-veg'], ['eggetarian', 'Veg + egg'], ['veg', 'Veg'], ['jain', 'Jain']] as const;
const ALLERGENS = [
  ['peanut', 'Peanuts'], ['tree_nut', 'Tree nuts'], ['dairy', 'Dairy'], ['gluten', 'Gluten'], ['egg', 'Egg'],
  ['soy', 'Soy'], ['fish', 'Fish'], ['shellfish', 'Shellfish'],
] as const;

/** Reads the profile fields below out of a submitted form. */
export function readProfile(form: FormData) {
  return {
    name: form.get('name'),
    city: form.get('city'),
    address: form.get('address'),
    diet: form.get('diet'),
    allergens: form.getAll('allergens'),
    default_budget: Number(form.get('default_budget')),
  };
}

const chip = 'inline-flex min-h-10 cursor-pointer items-center rounded-full border border-line bg-card px-3.5 text-sm font-medium has-focus-visible:outline-2';

/** Diet and allergies, shared by the profile and the group-order page. */
export function FoodRules({ user }: { user?: User }) {
  return (
    <>
      <fieldset>
        <legend className="mb-1.5 font-medium">Diet</legend>
        <div className="flex flex-wrap gap-2">
          {DIETS.map(([value, label]) => (
            <label key={value} className={`${chip} has-checked:border-leaf has-checked:bg-leaf has-checked:text-white`}>
              <input type="radio" name="diet" value={value} defaultChecked={(user?.diet ?? 'nonveg') === value} className="sr-only" />{label}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="mb-1.5 font-medium">Allergies</legend>
        <div className="flex flex-wrap gap-2">
          {ALLERGENS.map(([value, label]) => (
            <label key={value} className={`${chip} has-checked:border-mirch has-checked:bg-mirch has-checked:text-white`}>
              <input type="checkbox" name="allergens" value={value} defaultChecked={user?.allergens.includes(value)} className="sr-only" />{label}
            </label>
          ))}
        </div>
      </fieldset>
    </>
  );
}

export function ProfileFields({ user, cities }: { user?: User; cities: string[] }) {
  return (
    <>
      <label className="grid gap-1.5 font-medium">Name
        <input className="field font-normal" name="name" required maxLength={80} autoComplete="name" defaultValue={user?.name} />
      </label>
      <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
        <label className="grid gap-1.5 font-medium">City
          <select className="field font-normal" name="city" defaultValue={user?.city}>
            {cities.map((city) => <option key={city}>{city}</option>)}
          </select>
        </label>
        <label className="grid gap-1.5 font-medium">Address
          <input className="field font-normal" name="address" required maxLength={300} autoComplete="street-address" defaultValue={user?.address} />
        </label>
      </div>
      <FoodRules user={user} />
      <label className="grid gap-1.5 font-medium">Usual budget per order (₹)
        <input className="field max-w-40 font-normal" name="default_budget" type="number" min={50} max={100000} required defaultValue={user?.default_budget ?? 500} />
      </label>
    </>
  );
}
