// Prompt 3: shows every design-system component so the look can be reviewed. Dev/review page (not linked in nav).
// The sample strings below are intentionally hard-coded: they are test content, including long Amharic text.
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  Checkbox,
  CrisisButton,
  DatePicker,
  Dialog,
  Drawer,
  EmptyState,
  ErrorState,
  Field,
  FilterChips,
  Input,
  LanguageSwitcher,
  PriceTag,
  ProfessionalCard,
  ProfessionalCardSkeleton,
  RadioGroup,
  Rating,
  SearchBar,
  Select,
  Skeleton,
  Stepper,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  ThemeSwitcher,
  TimeSlotPicker,
  VerifiedBadge,
  useToast,
} from "@healconnect/ui";
import { formatEthiopian } from "@healconnect/shared";
import { Info } from "lucide-react";
import * as React from "react";
import { Link } from "react-router-dom";

const LONG_AM = "በኢትዮጵያ ውስጥ ላሉ ሰዎች የአእምሮ ጤና ባለሙያዎችን በግል እና በቀላሉ ማግኘት የሚያስችል አገልግሎት";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4">
      <h2 className="border-b border-line pb-2 text-xl font-semibold text-navy">{title}</h2>
      {children}
    </section>
  );
}

export default function DesignPage() {
  const [dialog, setDialog] = React.useState(false);
  const [drawer, setDrawer] = React.useState(false);
  const [chips, setChips] = React.useState<string[]>(["VIDEO"]);
  const [radio, setRadio] = React.useState("video");
  const [rating, setRating] = React.useState(4);
  const [search, setSearch] = React.useState("");
  const [lang, setLang] = React.useState("am");
  const [date, setDate] = React.useState<string | null>(null);
  const [slot, setSlot] = React.useState<string | null>(null);
  const toast = useToast();

  const days = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(Date.UTC(2026, 11, 7 + i, 9));
    return {
      date: d.toISOString().slice(0, 10),
      weekdayLabel: d.toLocaleDateString("en-US", { weekday: "short" }),
      dayLabel: d.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
      ethiopianLabel: formatEthiopian(d, "am").replace(/, \d+$/, ""),
      slots:
        i === 2
          ? []
          : ["09:00", "10:00", "11:00", "14:00", "15:00", "16:00"].map((h) => ({
              startsAt: `${d.toISOString().slice(0, 10)}T${h}`,
              label: h,
            })),
    };
  });

  return (
    <div className="hc-container space-y-12 py-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-navy">Design system</h1>
          <p className="text-ink-muted">HealConnect components. Calm, simple, accessible.</p>
        </div>
        <ThemeSwitcher label="Theme" labels={{ light: "Light", dark: "Dark", system: "Device" }} />
      </div>

      <Section title="Colors">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
          {[
            ["Navy", "bg-navy"],
            ["Teal", "bg-teal"],
            ["Soft teal", "bg-teal-soft"],
            ["Surface", "bg-surface"],
            ["Page", "bg-page"],
            ["Muted text", "bg-ink-muted"],
            ["Line", "bg-line"],
            ["Control edge", "bg-line-strong"],
            ["Danger", "bg-danger"],
            ["Success", "bg-success"],
            ["Rating", "bg-rating"],
            ["Inverse", "bg-inverse"],
          ].map(([n, c]) => (
            <div key={n}>
              <div className={`h-16 rounded-card border border-line ${c}`} />
              <p className="mt-1 text-sm text-ink-muted">{n}</p>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Typography">
        <h1 className="text-3xl font-bold text-navy">Find the right professional, privately.</h1>
        <p className="text-lg text-ink">Body large: plain words and short sentences.</p>
        <p className="text-ink-muted">Secondary text in gray #5B6770.</p>
        <p lang="am" className="text-lg">
          {LONG_AM}
        </p>
        <p lang="om">Ogeessa fayyaa sammuu sirrii ta’e dhuunfaan argadhu.</p>
      </Section>

      <Section title="Buttons">
        <div className="flex flex-wrap gap-3">
          <Button>Primary</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="danger">Danger</Button>
          <Button loading>Loading</Button>
          <Button disabled>Disabled</Button>
          <Button size="sm">Small</Button>
          <Button size="lg">Large</Button>
          <Button lang="am">ቀጠሮ ይያዙ</Button>
        </div>
      </Section>

      <Section title="Form controls">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Nickname" hint="Professionals see this name.">
            <Input placeholder="e.g. Sunrise" />
          </Field>
          <Field label="Phone number" error="Use international format, for example +251911234567">
            <Input defaultValue="0911" />
          </Field>
          <Field label="City">
            <Select defaultValue="Addis Ababa">
              <option>Addis Ababa</option>
              <option>Adama</option>
            </Select>
          </Field>
          <Field label="Date" hint="Ethiopian calendar shown below">
            <DatePicker ethiopianLabel={formatEthiopian(new Date(), "am")} />
          </Field>
          <Field label="Note" optionalLabel="optional" className="sm:col-span-2">
            <Textarea placeholder={LONG_AM} />
          </Field>
          <Checkbox label="I agree to the privacy policy" />
          <Switch label="Stay anonymous" description="Professionals see your nickname only." defaultChecked />
        </div>
        <RadioGroup
          layout="cards"
          value={radio}
          onValueChange={setRadio}
          aria-label="Session type"
          options={[
            { value: "video", label: "Video", description: "Face to face on screen" },
            { value: "voice", label: "Voice", description: "Audio only. Good for slow internet" },
            { value: "chat", label: "ጽሑፍ", description: LONG_AM },
          ]}
        />
      </Section>

      <Section title="Search and filters">
        <SearchBar
          value={search}
          onChange={setSearch}
          placeholder="Name, concern or specialty"
          buttonLabel="Search"
          label="Search"
        />
        <FilterChips
          label="Session type"
          selected={chips}
          onToggle={(v) => setChips((c) => (c.includes(v) ? c.filter((x) => x !== v) : [...c, v]))}
          options={[
            { value: "VIDEO", label: "Video" },
            { value: "VOICE", label: "Voice" },
            { value: "CHAT", label: "Chat" },
            { value: "IN_PERSON", label: "በአካል" },
          ]}
        />
        <LanguageSwitcher value={lang} onChange={setLang} label="Language" />
      </Section>

      <Section title="Badges, avatar, rating, price">
        <div className="flex flex-wrap items-center gap-3">
          <VerifiedBadge label="Verified" />
          <Badge>Anxiety</Badge>
          <Badge tone="success">Confirmed</Badge>
          <Badge tone="warning">Waiting for payment</Badge>
          <Badge tone="danger">Cancelled</Badge>
          <Avatar name="Selamawit Tesfaye" />
          <Avatar name="Dawit Bekele" size={40} />
          <Rating value={4.6} count={23} label="Rating 4.6 out of 5" countLabel="(23 reviews)" />
          <Rating value={rating} onChange={setRating} label="Your rating" />
          <PriceTag amount={1200} currency="ETB" prefix="From" suffix="/ session" />
          <PriceTag amount={27} currency="USD" />
        </div>
      </Section>

      <Section title="Stepper">
        <Stepper label="Booking steps" steps={["Session", "Time", "Review", "Pay"]} current={1} />
      </Section>

      <Section title="Time slot picker">
        <TimeSlotPicker
          label="Days"
          slotsLabel="Available times"
          days={days}
          selectedDate={date}
          onSelectDate={setDate}
          selectedSlot={slot}
          onSelectSlot={setSlot}
          emptyLabel="No free times on this day. Try another day."
        />
      </Section>

      <Section title="Professional card">
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          <ProfessionalCard
            href="/design"
            linkComponent={Link}
            name="Selamawit Tesfaye"
            title="Dr."
            typeLabel="Psychiatrist"
            canPrescribe
            prescribeLabel="Can prescribe medicine"
            verifiedLabel="Verified"
            specializations={["Depression", "Anxiety", "Mood swings"]}
            specializationsLabel="Specialty"
            city="Addis Ababa"
            languages={["Amharic", "English"]}
            sessionTypes={[
              { type: "VIDEO", label: "Video" },
              { type: "VOICE", label: "Voice" },
              { type: "CHAT", label: "Chat" },
            ]}
            sessionTypesLabel="Session types"
            rating={4.8}
            reviewCount={31}
            ratingLabel="Rating 4.8 out of 5"
            reviewCountLabel="(31 reviews)"
            price={1200}
            currency="ETB"
            fromLabel="From"
            nextAvailableLabel="Free today at 3:00 PM"
          />
          <ProfessionalCard
            href="/design"
            linkComponent={Link}
            name="ሐና ግርማ"
            typeLabel="ክሊኒካል ሳይኮሎጂስት"
            canPrescribe={false}
            prescribeLabel=""
            verifiedLabel="የተረጋገጠ"
            specializations={["ጭንቀት", "የስሜት ቁስለት"]}
            specializationsLabel="ሙያ"
            city="አዲስ አበባ"
            languages={["አማርኛ"]}
            sessionTypes={[
              { type: "VIDEO", label: "ቪዲዮ" },
              { type: "PHONE", label: "ስልክ" },
            ]}
            rating={0}
            reviewCount={0}
            ratingLabel="No rating"
            reviewCountLabel=""
            price={650}
            currency="ETB"
            fromLabel="ከ"
          />
          <ProfessionalCardSkeleton />
        </div>
      </Section>

      <Section title="Tabs">
        <Tabs defaultValue="up">
          <TabsList>
            <TabsTrigger value="up">Upcoming</TabsTrigger>
            <TabsTrigger value="past">Past</TabsTrigger>
          </TabsList>
          <TabsContent value="up">
            <Card>Upcoming content</Card>
          </TabsContent>
          <TabsContent value="past">
            <Card>Past content</Card>
          </TabsContent>
        </Tabs>
      </Section>

      <Section title="States">
        <div className="grid gap-4 md:grid-cols-3">
          <Card>
            <EmptyState
              title="No upcoming sessions"
              description="When you book a session, it shows here."
              action={<Button>Find a professional</Button>}
            />
          </Card>
          <Card>
            <ErrorState
              title="Something went wrong"
              description="Please check your internet and try again."
              retryLabel="Try again"
              onRetry={() => undefined}
            />
          </Card>
          <Card className="space-y-3">
            <Skeleton className="h-6 w-2/3" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-5/6" />
            <Skeleton className="h-10 w-1/2" />
          </Card>
        </div>
        <Alert tone="info" icon={Info} title="We hold this time for 15 minutes">
          Complete payment to confirm.
        </Alert>
        <Alert tone="danger" title="Payment did not go through">
          No money was taken.
        </Alert>
      </Section>

      <Section title="Overlays">
        <div className="flex flex-wrap gap-3">
          <Button variant="secondary" onClick={() => setDialog(true)}>
            Open dialog
          </Button>
          <Button variant="secondary" onClick={() => setDrawer(true)}>
            Open drawer
          </Button>
          <Button
            variant="secondary"
            onClick={() => toast({ title: "Saved", description: "Your changes are saved.", tone: "success" })}
          >
            Show toast
          </Button>
          <CrisisButton label="Need help now?" onClick={() => setDialog(true)} floating={false} />
        </div>
        <Dialog
          open={dialog}
          onOpenChange={setDialog}
          title="Cancel this booking?"
          description="You will get 100% back."
          closeLabel="Close"
        >
          <div className="flex gap-2">
            <Button variant="danger">Yes, cancel</Button>
            <Button variant="secondary" onClick={() => setDialog(false)}>
              Keep booking
            </Button>
          </div>
        </Dialog>
        <Drawer
          open={drawer}
          onOpenChange={setDrawer}
          title="Filters"
          closeLabel="Close"
          footer={<Button block>Show results</Button>}
        >
          <p className="text-ink-muted">Filter content goes here.</p>
        </Drawer>
      </Section>
    </div>
  );
}
