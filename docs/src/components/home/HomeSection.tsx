interface HomeSectionProps {
  title: string;
  lead?: string;
  children: React.ReactNode;
}

/** One section of the home page: a centered heading over its content. */
export const HomeSection: React.FC<HomeSectionProps> = ({ title, lead, children }) => (
  <section className="hs s-wrap">
    <div className="hs-head">
      <h2>{title}</h2>
      {lead !== undefined && <p>{lead}</p>}
    </div>
    {children}
  </section>
);
