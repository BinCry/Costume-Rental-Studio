import { useState } from 'react';
import { DetailDialog } from './ui';

const columns = ['Size', 'Cao (cm)', 'Nặng (kg)', 'Ngực (cm)', 'Eo (cm)', 'Hông (cm)'];
const charts = [
  {
    title: 'Nữ',
    rows: [
      ['S', '150–157', '42–48', '80–84', '62–66', '86–90'],
      ['M', '155–162', '48–54', '84–88', '66–70', '90–94'],
      ['L', '160–167', '54–60', '88–92', '70–75', '94–98'],
      ['XL', '163–170', '60–67', '92–97', '75–80', '98–103'],
    ],
  },
  {
    title: 'Nam',
    rows: [
      ['S', '158–165', '50–57', '84–88', '70–75', '86–90'],
      ['M', '163–170', '57–65', '88–94', '75–81', '90–95'],
      ['L', '168–176', '65–73', '94–100', '81–87', '95–100'],
      ['XL', '174–182', '73–82', '100–106', '87–94', '100–106'],
    ],
  },
];

export function SizeGuide({ selectedSize }: { selectedSize?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="text-button" onClick={() => setOpen(true)}>
        Gợi ý chọn size
      </button>
      {open && (
        <DetailDialog
          title="Bảng size"
          className="size-guide-dialog"
          closeLabel="Đóng bảng size"
          onClose={() => setOpen(false)}
        >
          <div className="size-guide">
            <figure>
              <svg viewBox="0 0 220 330" role="img" aria-label="Vị trí đo ngực, eo và hông">
                <g className="size-guide-body">
                  <circle cx="80" cy="34" r="20" />
                  <path d="M72 52v12c0 6-26 8-34 16-6 6-8 40-10 78l10 2 10-58c4 18 6 30 4 42-4 18-10 30-10 52 0 40 8 76 12 122h16l10-110 10 110h16c4-46 12-82 12-122 0-22-6-34-10-52-2-12 0-24 4-42l10 58 10-2c-2-38-4-72-10-78-8-8-34-10-34-16V52z" />
                </g>
                {[
                  ['1', 'Ngực', 104, 50, 110],
                  ['2', 'Eo', 144, 54, 106],
                  ['3', 'Hông', 186, 42, 118],
                ].map(([step, label, y, from, to]) => (
                  <g key={step}>
                    <line x1={from} x2={to} y1={y} y2={y} className="size-guide-tape" />
                    <line x1={to} x2="148" y1={y} y2={y} className="size-guide-leader" />
                    <text x="154" y={Number(y) + 5}>
                      {step}. {label}
                    </text>
                  </g>
                ))}
              </svg>
              <figcaption>
                Đo sát người, không siết thước. Ngực và hông đo chỗ nở nhất, eo đo chỗ nhỏ nhất.
              </figcaption>
            </figure>
            <div className="size-guide-tables">
              {charts.map((chart) => (
                <div className="size-guide-scroll" key={chart.title}>
                  <table>
                    <caption>{chart.title}</caption>
                    <thead>
                      <tr>
                        {columns.map((column) => (
                          <th scope="col" key={column}>
                            {column}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {chart.rows.map(([size, ...values]) => (
                        <tr key={size} className={size === selectedSize ? 'selected' : undefined}>
                          <th scope="row">{size}</th>
                          {values.map((value, index) => (
                            <td key={columns[index + 1]}>{value}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
              <p>
                Số đo tham khảo, từng mẫu có thể chênh 1–2 cm. Nếu ở giữa hai size, chọn size lớn
                hơn. Cần tư vấn thêm, hãy nhắn cho Studio.
              </p>
            </div>
          </div>
        </DetailDialog>
      )}
    </>
  );
}
