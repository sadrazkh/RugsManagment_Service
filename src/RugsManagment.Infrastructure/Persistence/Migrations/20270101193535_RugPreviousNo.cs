using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace RugsManagment.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class RugPreviousNo : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "PreviousNo",
                table: "Rugs",
                type: "character varying(60)",
                maxLength: 60,
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_Rugs_TenantId_PreviousNo",
                table: "Rugs",
                columns: new[] { "TenantId", "PreviousNo" },
                filter: "\"PreviousNo\" IS NOT NULL");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_Rugs_TenantId_PreviousNo",
                table: "Rugs");

            migrationBuilder.DropColumn(
                name: "PreviousNo",
                table: "Rugs");
        }
    }
}
